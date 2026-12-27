import fs from 'fs';
import http from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildColorlightFlashArgs,
  classifyOpenFpgaLoaderOutput,
  createApp,
  validateFlashOptionsInput,
} from '../server';
import { INITIAL_PROJECTS } from '../src/data/sampleProjects';
import { createDatabase } from '../src/db/index';
import { createRepository } from '../src/db/repository';
import { FpgaProject, IpBlockDefinition } from '../src/types/fpga';
import {
  CONNECTOR_BLOCK_IDS,
  buildProjectSourceBundle,
  exportProjectToIceJson,
  generateLpfContent,
  generateTopVerilog,
} from '../src/utils/codeGenerators';
import { lintVerilogSource } from '../src/utils/verilogLinter';
import { extractVerilogSymbols, getVerilogCompletions } from '../src/utils/verilogAutocomplete';
import { verifyProjectPreflight } from '../src/utils/rtlVerifier';
import { getAllCatalogBlocks, getIpBlock } from '../src/data/ipCatalog';
import {
  applyParameterValuesToVerilog,
  detectUnmappedIce40Primitives,
  extractParameterValuesFromVerilog,
  parseToolchainLogs,
  parseVerilogModule,
  rewriteVerilogModuleName,
  sanitizeVerilogIdentifier,
  sanitizeVerilogModuleSource,
  sanitizeVerilogZeroWidthLiterals,
  translateIce40PrimitivesForEcp5,
} from '../src/utils/verilogParser';
import { SAMPLE_ICE_FILES, migrateIceToEcp5WithReport, parseIceFile } from '../src/utils/iceParser';
import { COLORLIGHT_BOARDS, getDefaultPinsForRevision } from '../src/data/boards';
import {
  describePinLocation,
  ensurePinForAddedNode,
  getGroupedBoardPinChoices,
  getLinkedPinBindingsForNode,
  getUnusedPins,
  removePinsForDeletedNode,
  resolveLiveNodeHeader,
  switchBoardRevisionSynced,
  syncCanvasNodesFromPins,
  updateNodePinSynced,
  updatePinAssignmentSynced,
} from '../src/utils/pinSync';
import { computeCompactTidyLayout } from '../src/utils/canvasLayout';
import { getExpandedSubPorts, parsePortSliceId } from '../src/utils/portSlice';
import {
  NodeRect,
  SCHEMATIC_BODY_PAD_TOP,
  SCHEMATIC_COL_STEP,
  SCHEMATIC_GRID_SIZE,
  SCHEMATIC_HEADER_HEIGHT,
  SCHEMATIC_NODE_WIDTH,
  SCHEMATIC_PORT_ROW_HEIGHT,
  SCHEMATIC_PORT_STUB_LEN,
  WireRouterInput,
  computeMinCorridorGap,
  constrainDraggedNodePosition,
  getSchematicNodeHeight,
  routeSchematicWires,
} from '../src/utils/wireRouter';

describe('Verilog-2001 Parser & Toolchain Log Parser', () => {
  it('parses ANSI module parameters, bus widths, and directions accurately', () => {
    const src = `module custom_filter #(
      parameter integer DATA_WIDTH = 16,
      parameter [0:0] BYPASS = 1'b0
    ) (
      input  wire                  clk,
      input  wire                  rst_n,
      input  wire [DATA_WIDTH-1:0] din,
      output reg  [DATA_WIDTH-1:0] dout,
      output wire                  valid
    );
      always @(posedge clk) begin
        if (!rst_n) dout <= 0;
        else dout <= din;
      end
      assign valid = ~BYPASS;
    endmodule`;

    const parsed = parseVerilogModule(src);
    expect(parsed.errors).toEqual([]);
    expect(parsed.moduleName).toBe('custom_filter');
    expect(parsed.parameters).toHaveLength(2);
    expect(parsed.parameters[0]).toMatchObject({ name: 'DATA_WIDTH', type: 'number', defaultValue: 16 });
    expect(parsed.parameters[1]).toMatchObject({ name: 'BYPASS', type: 'boolean', defaultValue: false });
    expect(parsed.ports).toHaveLength(5);
    expect(parsed.ports.find((p) => p.id === 'din')?.width).toBe(16);
    expect(parsed.ports.find((p) => p.id === 'dout')?.direction).toBe('output');
  });

  it('parses non-ANSI Verilog port declarations', () => {
    const src = `module legacy_cnt(clk, q);
      input clk;
      output reg [7:0] q;
      always @(posedge clk) q <= q + 1'b1;
    endmodule`;
    const parsed = parseVerilogModule(src);
    expect(parsed.errors).toEqual([]);
    expect(parsed.moduleName).toBe('legacy_cnt');
    expect(parsed.ports).toEqual([
      expect.objectContaining({ id: 'clk', direction: 'input', width: 1 }),
      expect.objectContaining({ id: 'q', direction: 'output', width: 8 }),
    ]);
  });

  it('catches syntax errors (missing endmodule, digit-leading name, unbalanced begin/end)', () => {
    expect(parseVerilogModule('module 74hc245(input a); endmodule').errors.length).toBeGreaterThan(0);
    expect(parseVerilogModule('module bad(input a); assign x = a;').errors.length).toBeGreaterThan(0);
    expect(
      parseVerilogModule('module bad2(input clk); always @(posedge clk) begin endmodule').errors.length
    ).toBeGreaterThan(0);
  });

  it('sanitizes identifiers and rewrites module names cleanly', () => {
    expect(sanitizeVerilogIdentifier('74hc245-buf', 'ip')).toBe('ip_74hc245_buf');
    const rewritten = rewriteVerilogModuleName('module my_ip(input a); endmodule', 'my_ip_u2');
    expect(rewritten).toContain('module my_ip_u2(');
  });

  it('parses authentic Yosys & nextpnr-ecp5 logs', () => {
    const yosysLogs = [
      '=== top ===',
      '   Number of cells:               412',
      '     DP16KD                         2',
      '     EHXPLLL                        1',
      '     LUT4                         284',
    ];
    const nextpnrLogs = [
      "Info:            TRELLIS_SLICE:   190/12144     1%",
      "Info:                   DP16KD:     2/   56     3%",
      "Info:                  EHXPLLL:     1/    2    50%",
      "Info: Max frequency for clock 'net_sys_clk_gen_clkop': 94.12 MHz (PASS at 50.00 MHz)",
      "Info: Max delay sys_clk_gen.clkop -> top_u.cnt_reg[3]: 4.18 ns",
    ];
    const metrics = parseToolchainLogs(yosysLogs, nextpnrLogs, 312450, 50);
    expect(metrics.lutsUsed).toBe(284);
    expect(metrics.ebrUsed).toBe(2);
    expect(metrics.pllUsed).toBe(1);
    expect(metrics.achievedFreqMhz).toBe(94.12);
    expect(metrics.wnsNs).toBeCloseTo(9.38, 1);
    expect(metrics.bitstreamBytes).toBe(312450);
    expect(metrics.criticalPaths).toHaveLength(1);
    expect(metrics.criticalPaths[0].delayNs).toBe(4.18);
  });
});

describe('Top-Level RTL, LPF & Pre-Flight Verification', () => {
  it('verifies all starter templates pass Pre-Flight without RTL/LPF/wire/PLL errors', () => {
    for (const proj of INITIAL_PROJECTS) {
      const res = verifyProjectPreflight(proj);
      const errors = res.diagnostics.filter((d) => d.severity === 'error');
      expect(errors, `Errors in ${proj.id}: ${JSON.stringify(errors)}`).toEqual([]);
      expect(res.passed).toBe(true);
      expect(res.generatedFiles['top.v']).toContain('module top');
      expect(res.generatedFiles['colorlight_5a75e.lpf']).toContain('LOCATE COMP');
    }
  });

  it('supports 1-to-many fanout and 74HC245 legal identifier generation in top.v', () => {
    const blinky = INITIAL_PROJECTS.find((p) => p.id === 'blinky_uart_hub75')!;
    const topV = generateTopVerilog(blinky);
    // Single canonical net from sys_clk_gen.clkop feeding both TOP_LOGIC and EBR
    expect(topV).toContain('wire net_sys_clk_gen_clkop;');
    expect(topV).toContain('.clk_50m(net_sys_clk_gen_clkop)');
    expect(topV).toContain('.clka(net_sys_clk_gen_clkop)');
    // HUB75 RGB & Sync bit-slicing
    expect(topV).toContain('assign hub75_r0 = net_top_logic_hub75_rgb[0];');
    expect(topV).toContain('assign hub75_clk = net_top_logic_hub75_sync[1];');

    // Also verify 74hc245_out_buffer instantiates module buf_74hc245 (not invalid digit-leading name)
    const hubProj = structuredClone(INITIAL_PROJECTS.find((p) => p.id === 'hub75_led_matrix_64x32')!) as FpgaProject;
    hubProj.nodes.push({
      id: 'n-74hc',
      blockId: '74hc245_out_buffer',
      instanceName: 'u_buf_74hc',
      x: 920,
      y: 340,
      parameterValues: {},
    });
    const hubBundle = buildProjectSourceBundle(hubProj);
    expect(hubBundle['top.v']).toContain('buf_74hc245');
    expect(hubBundle['ip/buf_74hc245.v']).toContain('module buf_74hc245');
    expect(generateLpfContent(hubProj)).toContain('SYSCONFIG');
  });

  it('detects bus width mismatches, multi-drivers, invalid pins, 74HC245 violations, and out-of-range PLL VCO', () => {
    const base = structuredClone(INITIAL_PROJECTS[0]) as FpgaProject;
    // 1. Multi-driver contention + width mismatch
    base.wires.push({
      id: 'bad_w',
      sourceNodeId: 'n-top',
      sourcePortId: 'hub75_rgb',
      targetNodeId: 'n-ebr',
      targetPortId: 'dina', // 32-bit vs 6-bit
    });
    base.wires.push({
      id: 'bad_w2',
      sourceNodeId: 'n-board',
      sourcePortId: 'clk_25m',
      targetNodeId: 'n-top',
      targetPortId: 'clk_50m', // second driver on clk_50m
    });
    // 2. Invalid pin + 74HC245 input violation
    base.pins[0] = { ...base.pins[0], physicalPin: 'Z99' };
    const hubPinIdx = base.pins.findIndex((p) => p.isHub75);
    if (hubPinIdx >= 0) base.pins[hubPinIdx] = { ...base.pins[hubPinIdx], direction: 'INPUT' };
    // 3. Out-of-range PLL target clock (> 400 MHz)
    base.pllConfig.outputs[0].targetFreqMhz = 450;

    const res = verifyProjectPreflight(base);
    expect(res.passed).toBe(false);
    const msgs = res.diagnostics.map((d) => d.message).join(' | ');
    expect(msgs).toContain('Bus width mismatch');
    expect(msgs).toContain('Multi-driver contention');
    expect(msgs).toContain('Invalid CABGA256');
    expect(msgs).toContain('74HC245 hardware guard violation');
    expect(msgs).toContain('outside Lattice ECP5 limits');
  });
});

describe('SQLite + DrizzleORM Persistence & Express API Integration', () => {
  let closeDb: (() => void) | null = null;
  let server: http.Server | null = null;

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
    if (closeDb) {
      closeDb();
      closeDb = null;
    }
  });

  async function startTestServer() {
    const handle = createDatabase(':memory:');
    closeDb = handle.close;
    const repo = createRepository(handle);
    const app = createApp(repo);
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as { port: number };
    return { baseUrl: `http://127.0.0.1:${addr.port}`, repo };
  }

  it('persists projects, custom IP blocks, build jobs, and workspace settings end-to-end', async () => {
    const { baseUrl } = await startTestServer();

    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({ ok: true, db: 'sqlite+drizzle' });

    // Initial seeded projects
    const listRes = await fetch(`${baseUrl}/api/projects`);
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as { projects: FpgaProject[]; activeProjectId: string };
    expect(listData.projects.length).toBe(INITIAL_PROJECTS.length);

    // Reject invalid Verilog on custom IP endpoint
    const badIpRes = await fetch(`${baseUrl}/api/ip-blocks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ verilogModule: 'not verilog code' }),
    });
    expect(badIpRes.status).toBe(400);

    // Create valid Custom IP Block
    const customIpPayload: Partial<IpBlockDefinition> = {
      title: 'custom_pwm_led',
      subtitle: 'User custom Verilog PWM',
      category: 'display-io',
      colorTheme: 'teal',
      symbolKey: 'pwm_waves',
      verilogModule: `module custom_pwm_led(input wire clk, input wire rst_n, output reg led_o);
        always @(posedge clk or negedge rst_n) begin
          if (!rst_n) led_o <= 1'b0;
          else led_o <= ~led_o;
        end
      endmodule`,
    };
    const createIpRes = await fetch(`${baseUrl}/api/ip-blocks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(customIpPayload),
    });
    expect(createIpRes.status).toBe(201);
    const { ipBlock } = (await createIpRes.json()) as { ipBlock: IpBlockDefinition };
    expect(ipBlock.id).toBe('custom_pwm_led');
    expect(ipBlock.ports).toHaveLength(3);

    // Integrate Custom IP into a new project and verify top.v generation + build history
    const customProj = structuredClone(INITIAL_PROJECTS[0]) as FpgaProject;
    customProj.id = 'custom_test_proj';
    customProj.name = 'custom_test_proj.ice';
    customProj.nodes.push({
      id: 'n-custom-1',
      blockId: ipBlock.id,
      instanceName: 'pwm_u1',
      x: 420,
      y: 420,
      parameterValues: {},
    });

    const createProjRes = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(customProj),
    });
    expect(createProjRes.status).toBe(201);

    // Run preflight using custom IP definition
    const preflight = verifyProjectPreflight(customProj, [ipBlock]);
    expect(preflight.passed).toBe(true);
    expect(preflight.generatedFiles['top.v']).toContain('custom_pwm_led pwm_u1');
    expect(preflight.generatedFiles['ip/custom_pwm_led.v']).toContain('module custom_pwm_led');

    // Record build job in SQLite
    const buildRes = await fetch(`${baseUrl}/api/projects/${customProj.id}/builds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'preflight',
        runner: 'preflight',
        status: 'success',
        targetFreqMhz: 50,
        lutsUsed: preflight.estimatedLuts,
        logs: { yosys: preflight.yosysLines, nextpnr: preflight.nextpnrLines, ecppack: [], openFPGALoader: [] },
      }),
    });
    expect(buildRes.status).toBe(201);

    const buildsGet = await fetch(`${baseUrl}/api/projects/${customProj.id}/builds`);
    const buildsData = (await buildsGet.json()) as { builds: unknown[] };
    expect(buildsData.builds).toHaveLength(1);

    // Clean up project + custom IP
    const delProj = await fetch(`${baseUrl}/api/projects/${customProj.id}`, { method: 'DELETE' });
    expect(delProj.status).toBe(200);
    const delIp = await fetch(`${baseUrl}/api/ip-blocks/${ipBlock.id}`, { method: 'DELETE' });
    expect(delIp.status).toBe(200);
  });
});

describe('Icestudio (.ice) Real 1:1 Parser & Dependency Verilog Compiler', () => {
  it('imports 03. Ring of four DFFs.ice faithfully without fabricating UART, EBR, or unused PLL blocks', () => {
    const sample = SAMPLE_ICE_FILES['03. Ring of four DFFs.ice'];
    const parsed = parseIceFile(sample.filename, JSON.stringify(sample.json));

    expect(parsed.dependencyNames).toEqual(['Biestable D (load)', 'Not', 'Corazon_ms']);
    expect(parsed.labelTunnels.sort()).toEqual(['loop', 'tic']);
    expect(parsed.infoNotes[0]).toContain('ring of four D flip-flops');

    const report = migrateIceToEcp5WithReport(parsed, {
      targetRevision: 'v6.0',
      clockMode: 'direct_25m',
      autoLpfHub75: false,
      groupHierarchy: true,
    });

    const proj = report.project;
    // Exact blocks: 1 implicit clk_25m + 4 DFF + 4 LED + 1 Not + 1 Constant(500) + 1 Corazon_ms = 12 hardware nodes + 1 Markdown note
    expect(proj.nodes.filter((n) => n.blockId !== 'basic_info')).toHaveLength(12);
    expect(proj.nodes.filter((n) => n.blockId === 'basic_info')).toHaveLength(1);
    expect(proj.nodes.some((n) => n.blockId === 'dp16kd_bram_4k')).toBe(false);
    expect(proj.nodes.some((n) => n.blockId === 'j19_inputs')).toBe(false);
    expect(proj.nodes.some((n) => n.blockId === 'ecppll')).toBe(false);

    // Tunnels `loop` and `tic` resolved into direct electrical nets
    expect(report.resolvedTunnels.sort()).toEqual(['loop', 'tic']);
    // 4 DFFs + 1 Heartbeat have implicit global clock wired to clk_25m [P6]
    expect(report.implicitClockTargets).toBe(5);
    // 4-LED design groups all outputs cleanly on HUB75 J1 instead of mixing T6 + J1
    expect(proj.pins.find((p) => p.signalName === 'led')?.physicalPin).toBe('C4');
    expect(proj.pins.find((p) => p.signalName === 'led_1')?.physicalPin).toBe('D4');
    expect(proj.pins.find((p) => p.signalName === 'led_2')?.physicalPin).toBe('E4');
    expect(proj.pins.find((p) => p.signalName === 'led_3')?.physicalPin).toBe('D3');

    // Verify full generated Verilog bundle & LPF pass Pre-Flight cleanly
    const preflight = verifyProjectPreflight(proj);
    const errors = preflight.diagnostics.filter((d) => d.severity === 'error');
    expect(errors, `Preflight errors: ${JSON.stringify(errors)}`).toEqual([]);
    expect(preflight.passed).toBe(true);
    expect(preflight.generatedFiles['top.v']).toContain('.ms(500)');
    expect(preflight.generatedFiles['top.v']).toContain('assign led =');
  });

  it('compiles UUID-ported nested composite dependencies cleanly into synthesizable Verilog', () => {
    const compositeIce = JSON.stringify({
      version: '1.2',
      package: { name: 'Double_Not_Test', description: 'Nested dependency test' },
      design: {
        board: 'ColorLight-5A-75E-V8',
        graph: {
          blocks: [
            { id: 'in-1', type: 'basic.input', position: { x: 40, y: 100 }, data: { name: 'BTN', pins: [{ value: 'M13' }] } },
            { id: 'comp-1', type: 'dep_double_not', position: { x: 240, y: 100 }, data: {} },
            { id: 'out-1', type: 'basic.output', position: { x: 460, y: 100 }, data: { name: 'LED', pins: [{ value: 'T6' }] } },
          ],
          wires: [
            { source: { block: 'in-1', port: 'out' }, target: { block: 'comp-1', port: 'uuid-pin-in' } },
            { source: { block: 'comp-1', port: 'uuid-pin-out' }, target: { block: 'out-1', port: 'in' } },
          ],
        },
      },
      dependencies: {
        dep_not: {
          version: '1.2',
          package: { name: 'InvGate' },
          design: {
            board: 'ColorLight-5A-75E-V8',
            graph: {
              blocks: [
                { id: 'a', type: 'basic.input', position: { x: 0, y: 0 }, data: { name: 'a' } },
                { id: 'y', type: 'basic.output', position: { x: 200, y: 0 }, data: { name: 'y' } },
                {
                  id: 'c',
                  type: 'basic.code',
                  position: { x: 100, y: 0 },
                  data: { code: 'assign y = ~a;', ports: { in: [{ name: 'a' }], out: [{ name: 'y' }] } },
                },
              ],
              wires: [
                { source: { block: 'a', port: 'out' }, target: { block: 'c', port: 'a' } },
                { source: { block: 'c', port: 'y' }, target: { block: 'y', port: 'in' } },
              ],
            },
          },
        },
        dep_double_not: {
          version: '1.2',
          package: { name: 'DoubleInv' },
          design: {
            board: 'ColorLight-5A-75E-V8',
            graph: {
              blocks: [
                { id: 'uuid-pin-in', type: 'basic.input', position: { x: 0, y: 0 }, data: { name: 'din' } },
                { id: 'g1', type: 'dep_not', position: { x: 100, y: 0 }, data: {} },
                { id: 'g2', type: 'dep_not', position: { x: 200, y: 0 }, data: {} },
                { id: 'uuid-pin-out', type: 'basic.output', position: { x: 300, y: 0 }, data: { name: 'dout' } },
              ],
              wires: [
                { source: { block: 'uuid-pin-in', port: 'out' }, target: { block: 'g1', port: 'a' } },
                { source: { block: 'g1', port: 'y' }, target: { block: 'g2', port: 'a' } },
                { source: { block: 'g2', port: 'y' }, target: { block: 'uuid-pin-out', port: 'in' } },
              ],
            },
          },
        },
      },
    });

    const parsed = parseIceFile('double_not.ice', compositeIce);
    const report = migrateIceToEcp5WithReport(parsed, {
      targetRevision: 'v8.0',
      clockMode: 'direct_25m',
      autoLpfHub75: false,
      groupHierarchy: true,
    });

    const preflight = verifyProjectPreflight(report.project);
    expect(preflight.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(preflight.passed).toBe(true);
    expect(preflight.generatedFiles['top.v']).toContain('module top');
    expect(Object.keys(preflight.generatedFiles).some((k) => k.startsWith('ip/'))).toBe(true);
  });
});

describe('Vivado Bus Expansion & Compact Cycle-Safe Tidy Layout', () => {
  it('expands multi-bit interface and bus ports into named sub-wires and byte slices, and generates valid sliced Verilog', () => {
    const rgbSubs = getExpandedSubPorts({
      id: 'hub75_rgb',
      name: 'hub75_rgb[5:0]',
      direction: 'output',
      width: 6,
      type: 'hub75',
    });
    expect(rgbSubs.map((s) => s.id)).toEqual([
      'hub75_rgb[0]',
      'hub75_rgb[1]',
      'hub75_rgb[2]',
      'hub75_rgb[3]',
      'hub75_rgb[4]',
      'hub75_rgb[5]',
    ]);
    expect(rgbSubs[0].shortLabel).toBe('r0 [0]');

    const dataSubs = getExpandedSubPorts({
      id: 'dina',
      name: 'dina[31:0]',
      direction: 'input',
      width: 32,
      type: 'bus',
    });
    expect(dataSubs.map((s) => s.id)).toEqual([
      'dina[7:0]',
      'dina[15:8]',
      'dina[23:16]',
      'dina[31:24]',
    ]);
    expect(parsePortSliceId('dina[15:8]')).toEqual({
      baseId: 'dina',
      isSlice: true,
      msb: 15,
      lsb: 8,
      width: 8,
    });

    // Test sub-wire wiring on blinky_uart_hub75:
    // 1. Replace full ram_wdata->dina wire with two non-overlapping 8-bit byte-slice wires onto EBR.dina[7:0] and EBR.dina[15:8]
    // 2. Wire single bit TOP_LOGIC.hub75_rgb[0] -> J20_OUT.led_in
    const proj = structuredClone(INITIAL_PROJECTS[0]) as FpgaProject;
    proj.wires = proj.wires.filter((w) => w.id !== 'w7' && w.id !== 'w11');
    proj.wires.push(
      {
        id: 'w_sub_bit',
        sourceNodeId: 'n-top',
        sourcePortId: 'hub75_rgb[0]',
        targetNodeId: 'n-j20',
        targetPortId: 'led_in',
      },
      {
        id: 'w_sub_lo',
        sourceNodeId: 'n-top',
        sourcePortId: 'ram_wdata[7:0]',
        targetNodeId: 'n-ebr',
        targetPortId: 'dina[7:0]',
      },
      {
        id: 'w_sub_hi',
        sourceNodeId: 'n-top',
        sourcePortId: 'ram_wdata[15:8]',
        targetNodeId: 'n-ebr',
        targetPortId: 'dina[15:8]',
      }
    );

    const preflight = verifyProjectPreflight(proj);
    expect(preflight.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(preflight.passed).toBe(true);
    const topV = preflight.generatedFiles['top.v'];
    expect(topV).toContain('assign led_status = net_top_logic_hub75_rgb[0];');
    expect(topV).toContain('assign net_in_ebr_dina[7:0] = net_top_logic_ram_wdata[7:0];');
    expect(topV).toContain('assign net_in_ebr_dina[15:8] = net_top_logic_ram_wdata[15:8];');
    expect(topV).toContain("assign net_in_ebr_dina[31:16] = 16'd0;");
    expect(topV).toContain('.dina(net_in_ebr_dina)');
  });

  it('produces compact consecutive 20px grid-snapped columns without wide cycle-induced gaps in Tidy Layout', () => {
    for (const proj of INITIAL_PROJECTS) {
      const arranged = computeCompactTidyLayout(proj.nodes, proj.wires, () => 180, SCHEMATIC_NODE_WIDTH);
      const uniqueXs = Array.from(new Set(arranged.map((n) => n.x))).sort((a, b) => a - b);
      // Starts at x=40, every column is on the 20px grid with clean corridor spacing (420..480px step)
      expect(uniqueXs[0]).toBe(40);
      for (let i = 0; i < uniqueXs.length; i++) {
        expect(uniqueXs[i] % SCHEMATIC_GRID_SIZE).toBe(0);
        if (i > 0) {
          const step = uniqueXs[i] - uniqueXs[i - 1];
          expect(step).toBeGreaterThanOrEqual(SCHEMATIC_NODE_WIDTH + SCHEMATIC_PORT_STUB_LEN * 2 + 80);
          // 9-net corridor in PicoRV32 SoC requires 60 + 9*20 = 240px gap (540px step) to preserve 20px pin escapes
          expect(step).toBeLessThanOrEqual(SCHEMATIC_COL_STEP + 60);
        }
      }
    }
    // Specifically verify blinky_uart_hub75 (which has TOP_LOGIC <-> EBR cycle) stays <= 4 columns
    const blinkyArranged = computeCompactTidyLayout(
      INITIAL_PROJECTS[0].nodes,
      INITIAL_PROJECTS[0].wires,
      () => 180,
      SCHEMATIC_NODE_WIDTH
    );
    const uniqueBlinkyXs = Array.from(new Set(blinkyArranged.map((n) => n.x)));
    expect(uniqueBlinkyXs.length).toBeLessThanOrEqual(4);
    // And verify riscv_picorv32_uart_soc keeps PLL strictly between BOARD_5A75E and rv32_core
    const socArranged = computeCompactTidyLayout(
      INITIAL_PROJECTS[1].nodes,
      INITIAL_PROJECTS[1].wires,
      () => 180,
      SCHEMATIC_NODE_WIDTH
    );
    const byName = (name: string) => socArranged.find((n) => n.instanceName === name)!;
    expect(byName('BOARD_5A75E').x).toBeLessThan(byName('soc_pll').x);
    expect(byName('soc_pll').x).toBeLessThan(byName('rv32_core').x);
    expect(byName('rv32_core').x).toBeLessThan(byName('wb_xbar').x);
  });

  it('resolves real Icestudio inputLabel -> outputLabel tunnels, deduplicates diamond DAG deps, and verifies J1-J16 pin uniqueness', async () => {
    // 1. Real Icestudio convention: basic.inputLabel receives driver wire on target.block; basic.outputLabel emits wire on source.block
    const diamondLeaf = {
      version: '1.2',
      package: { name: 'LeafXor' },
      design: {
        board: 'ColorLight-5A-75E-V8',
        graph: {
          blocks: [
            { id: 'a', type: 'basic.input', position: { x: 0, y: 0 }, data: { name: 'a' } },
            { id: 'b', type: 'basic.input', position: { x: 0, y: 60 }, data: { name: 'b' } },
            { id: 'y', type: 'basic.output', position: { x: 200, y: 30 }, data: { name: 'y' } },
            {
              id: 'c',
              type: 'basic.code',
              position: { x: 100, y: 30 },
              data: { code: 'assign y = a ^ b;', ports: { in: [{ name: 'a' }, { name: 'b' }], out: [{ name: 'y' }] } },
            },
          ],
          wires: [
            { source: { block: 'a', port: 'out' }, target: { block: 'c', port: 'a' } },
            { source: { block: 'b', port: 'out' }, target: { block: 'c', port: 'b' } },
            { source: { block: 'c', port: 'y' }, target: { block: 'y', port: 'in' } },
          ],
        },
      },
    };
    const midDep = {
      version: '1.2',
      package: { name: 'MidPair' },
      design: {
        board: 'ColorLight-5A-75E-V8',
        graph: {
          blocks: [
            { id: 'x', type: 'basic.input', position: { x: 0, y: 0 }, data: { name: 'x' } },
            { id: 'l1', type: 'dep_leaf', position: { x: 100, y: 0 }, data: {} },
            { id: 'l2', type: 'dep_leaf', position: { x: 100, y: 80 }, data: {} },
            { id: 'l3', type: 'dep_leaf', position: { x: 220, y: 40 }, data: {} },
            { id: 'z', type: 'basic.output', position: { x: 340, y: 40 }, data: { name: 'z' } },
          ],
          wires: [
            { source: { block: 'x', port: 'out' }, target: { block: 'l1', port: 'a' } },
            { source: { block: 'x', port: 'out' }, target: { block: 'l1', port: 'b' } },
            { source: { block: 'x', port: 'out' }, target: { block: 'l2', port: 'a' } },
            { source: { block: 'x', port: 'out' }, target: { block: 'l2', port: 'b' } },
            { source: { block: 'l1', port: 'y' }, target: { block: 'l3', port: 'a' } },
            { source: { block: 'l2', port: 'y' }, target: { block: 'l3', port: 'b' } },
            { source: { block: 'l3', port: 'y' }, target: { block: 'z', port: 'in' } },
          ],
        },
      },
    };
    const realTunnelIce = JSON.stringify({
      version: '1.2',
      package: { name: 'Real_Label_Tunnel_Ring' },
      design: {
        board: 'ColorLight-5A-75E-V8',
        graph: {
          blocks: [
            { id: 'in-k', type: 'basic.input', position: { x: 40, y: 40 }, data: { name: 'KEY', pins: [{ value: 'M13' }] } },
            { id: 'd1', type: 'dep_mid', position: { x: 200, y: 40 }, data: {} },
            { id: 'lbl-in', type: 'basic.inputLabel', position: { x: 340, y: 40 }, data: { name: 'sig_bus' } },
            { id: 'lbl-out', type: 'basic.outputLabel', position: { x: 420, y: 40 }, data: { name: 'sig_bus' } },
            { id: 'd2', type: 'dep_mid', position: { x: 540, y: 40 }, data: {} },
            { id: 'out-l', type: 'basic.output', position: { x: 700, y: 40 }, data: { name: 'LED', pins: [{ value: 'T6' }] } },
          ],
          wires: [
            { source: { block: 'in-k', port: 'out' }, target: { block: 'd1', port: 'x' } },
            { source: { block: 'd1', port: 'z' }, target: { block: 'lbl-in', port: 'in' } },
            { source: { block: 'lbl-out', port: 'out' }, target: { block: 'd2', port: 'x' } },
            { source: { block: 'd2', port: 'z' }, target: { block: 'out-l', port: 'in' } },
          ],
        },
      },
      dependencies: {
        dep_leaf: diamondLeaf,
        dep_mid: midDep,
      },
    });

    const parsed = parseIceFile('real_tunnel.ice', realTunnelIce);
    const report = migrateIceToEcp5WithReport(parsed, {
      targetRevision: 'v8.2',
      clockMode: 'direct_25m',
      autoLpfHub75: false,
      groupHierarchy: true,
    });
    expect(report.resolvedTunnels).toContain('sig_bus');
    // Must contain a direct net from first dep_mid to second dep_mid across the label tunnel
    const hasResolvedWire = report.project.wires.some(
      (w) => w.sourcePortId === 'z' && w.targetPortId === 'x'
    );
    expect(hasResolvedWire).toBe(true);

    // Deduplicated Verilog bundle must not duplicate `module ice_dep_leaf`
    const bundle = buildProjectSourceBundle(report.project);
    const combinedIp = Object.entries(bundle)
      .filter(([k]) => k.startsWith('ip/'))
      .map(([, v]) => v)
      .join('\n');
    const leafDeclCount = (combinedIp.match(/\bmodule\s+\w*LeafXor\w*\b/g) || []).length;
    expect(leafDeclCount).toBeLessThanOrEqual(1);

    const preflight = verifyProjectPreflight(report.project);
    expect(preflight.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(preflight.passed).toBe(true);

    // 2. Verify all 96 RGB data pins across Colorlight J1..J16 are strictly unique (zero overlaps like old J2.b1=H5)
    const { COLORLIGHT_BOARDS } = await import('../src/data/boards');
    for (const board of Object.values(COLORLIGHT_BOARDS)) {
      const rgbPins = board.hub75Headers.flatMap((h) => [
        h.pins.r0,
        h.pins.g0,
        h.pins.b0,
        h.pins.r1,
        h.pins.g1,
        h.pins.b1,
      ]);
      expect(rgbPins).toHaveLength(96);
      expect(new Set(rgbPins).size).toBe(96);
    }

    // 3. Verify 180 KB+ .ice project with 36 dependencies generates compact deduplicated payload (under 256 KB, not 10+ MB)
    const ringSample = SAMPLE_ICE_FILES['03. Ring of four DFFs.ice'];
    const parsedRing = parseIceFile(ringSample.filename, JSON.stringify(ringSample.json));
    const ringProj = migrateIceToEcp5WithReport(parsedRing, {
      targetRevision: 'v8.2',
      clockMode: 'direct_25m',
      autoLpfHub75: false,
      groupHierarchy: true,
    }).project;
    const serializedSize = Buffer.byteLength(JSON.stringify(ringProj), 'utf8');
    expect(serializedSize).toBeLessThan(256 * 1024);
  });
});

describe('Icestudio Essential & Core IP Collections Catalog Integrity', () => {
  it('validates unique IDs, zero Verilog-2001 parse errors, and exact 1:1 port parity across every catalog block', async () => {
    const { getAllCatalogBlocks, getBlockCollection } = await import('../src/data/ipCatalog');
    const blocks = getAllCatalogBlocks();

    const ids = new Set<string>();
    for (const block of blocks) {
      expect(ids.has(block.id), `Duplicate block ID: ${block.id}`).toBe(false);
      ids.add(block.id);

      if (['ice_input_pin', 'ice_output_pin', 'ice_constant', 'basic_info'].includes(block.id)) {
        continue;
      }

      const parsed = parseVerilogModule(block.verilogModule);
      expect(parsed.errors, `Verilog errors in ${block.id}: ${parsed.errors.join(', ')}`).toEqual([]);
      expect(parsed.moduleName).toBe(block.name);
      expect(parsed.ports.length, `Port count mismatch in ${block.id}`).toBe(block.ports.length);

      for (let i = 0; i < block.ports.length; i++) {
        expect(parsed.ports[i].id, `Port[${i}].id mismatch in ${block.id}`).toBe(block.ports[i].id);
        expect(parsed.ports[i].direction, `Port[${i}].direction mismatch in ${block.id}`).toBe(
          block.ports[i].direction
        );
        expect(parsed.ports[i].width, `Port[${i}].width mismatch in ${block.id}`).toBe(
          block.ports[i].width
        );
      }
    }

    // Ensure every requested collection is populated and contains its core blocks
    const byCol = (col: string) => blocks.filter((b) => getBlockCollection(b) === col).map((b) => b.title);

    expect(byCol('basic')).toEqual(
      expect.arrayContaining(['Input', 'Output', 'Constant', 'Memory (ROM Table)', 'Code (Custom RTL)', 'Information Note'])
    );
    expect(byCol('collection-default')).toEqual(
      expect.arrayContaining([
        '0 (Bit Low)', '1 (Bit High)', 'Mux 2-1',
        'AND', 'NAND', 'NOR', 'NOT', 'OR', 'XNOR', 'XOR',
        'Debouncer', 'Flip-flop-D', 'Flip-flop-T', 'Prescaler22', 'PrescalerN',
        'Pull-up-ecp5', 'Pull-up-ice40', 'Tri-state',
      ])
    );
    expect(byCol('iceGates')).toEqual(
      expect.arrayContaining([
        'And2', 'And3', 'And4', 'And5', 'And6', 'And-Bus2', 'And-Bus3', 'And-Bus4',
        'Or2', 'Or-bus2', 'Xor2', 'Nand2', 'Nor', 'Not', 'Not-x04',
      ])
    );
    expect(byCol('iceMux')).toEqual(
      expect.arrayContaining(['DeMux-1-2', 'DeMux-1-2-Bus', 'DeMux-1-2-verilog'])
    );
    expect(byCol('iceFF')).toEqual(
      expect.arrayContaining([
        'DFF', 'DFF-rst', 'Sys-DFF', 'Sys-DFF-ld', 'Sys-DFF-rst', 'Sys-DFF-ld-rst',
        'RS-FF-reset', 'RS-FF-set', 'TFF', 'TFF-rst', 'Sys-TFF', 'Sys-TFF-rst',
      ])
    );
    expect(byCol('iceCounter')).toEqual(
      expect.arrayContaining(['Counter-M-rst (02-Bits)', 'Counter-M-rst (04-Bits)', 'Counter-M-rst (08-Bits)'])
    );
    expect(byCol('iceSerial')).toEqual(
      expect.arrayContaining(['Serial-TX-sys', 'Serializer-TX-reg', 'Serial-rx-block'])
    );
    expect(byCol('Collection-Jedi')).toEqual(
      expect.arrayContaining([
        'displayBit', 'displayBit2', 'displayBit3', 'displayDEC', 'displayHEX',
        'Bin2BCD-comb', 'Bin2BCD-seq', 'BCD-ASCII',
        'i2c (Full Controller)', 'i2c-start', 'i2c-stop', 'i2c-data', 'i2c-io', 'i2c-nak', 'I2C_write', 'I2C_only_write',
        'spi-master-mode0-2MHZ', 'SPI_Master_Multibytes', 'SPI-slave-unit',
        'pwm (8-Bit)', 'pwm-92Hz', 'pwm-100Hz', 'ServoPWM-8bits', 'ServoTime-20ms',
      ])
    );
  });

  it('wires and verifies a multi-collection Icestudio project (PrescalerN -> Counter-M-rst -> displayDEC + basic_info + Pull-up-ecp5)', () => {
    const base = structuredClone(INITIAL_PROJECTS[0]) as FpgaProject;
    base.nodes = [
      { id: 'n-brd', blockId: 'board_colorlight_5a75e', instanceName: 'board_clk', x: 40, y: 80, parameterValues: { OSC_FREQ_MHZ: 25 } },
      { id: 'n-pre', blockId: 'ice_prescalern', instanceName: 'u_prescaler', x: 380, y: 80, parameterValues: { N: 22 } },
      { id: 'n-cnt', blockId: 'icecounter_m_rst_04', instanceName: 'u_cnt4', x: 740, y: 80, parameterValues: { INI: 0 } },
      { id: 'n-dec', blockId: 'jedi_display_dec', instanceName: 'u_7seg', x: 1100, y: 80, parameterValues: {} },
      { id: 'n-pu', blockId: 'ice_pull_up_ecp5', instanceName: 'u_pullup', x: 380, y: 320, parameterValues: {} },
      { id: 'n-const', blockId: 'ice_constant', instanceName: 'u_mod10', x: 380, y: 460, parameterValues: { VALUE: "4'd9" } },
      { id: 'n-note', blockId: 'basic_info', instanceName: 'u_note', x: 40, y: 320, parameterValues: { INFO: 'BCD Counter Demo' } },
    ];
    base.wires = [
      { id: 'w1', sourceNodeId: 'n-brd', sourcePortId: 'clk_25m', targetNodeId: 'n-pre', targetPortId: 'clk_in' },
      { id: 'w2', sourceNodeId: 'n-pre', sourcePortId: 'clk_out', targetNodeId: 'n-cnt', targetPortId: 'clk' },
      { id: 'w3', sourceNodeId: 'n-brd', sourcePortId: 'rst_n', targetNodeId: 'n-cnt', targetPortId: 'rst' },
      { id: 'w4', sourceNodeId: 'n-cnt', sourcePortId: 'q', targetNodeId: 'n-dec', targetPortId: 'i' },
      { id: 'w5', sourceNodeId: 'n-pu', sourcePortId: 'o', targetNodeId: 'n-cnt', targetPortId: 'cnt' },
      { id: 'w6', sourceNodeId: 'n-const', sourcePortId: 'constant-out', targetNodeId: 'n-cnt', targetPortId: 'm' },
    ];

    const res = verifyProjectPreflight(base);
    const errors = res.diagnostics.filter((d) => d.severity === 'error');
    expect(errors, `Unexpected preflight errors: ${JSON.stringify(errors)}`).toEqual([]);
    expect(res.passed).toBe(true);
    expect(res.generatedFiles['top.v']).toContain('ice_prescalern');
    expect(res.generatedFiles['top.v']).toContain('icecounter_m_rst_04');
    expect(res.generatedFiles['top.v']).toContain('jedi_display_dec');
    expect(res.generatedFiles['top.v']).toContain('// Note (u_note): BCD Counter Demo');
  });
});

describe('Toolchain Diagnostics, Verilog Compatibility & DB FK Protection', () => {
  let closeDb: (() => void) | null = null;
  let server: http.Server | null = null;

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
    if (closeDb) {
      closeDb();
      closeDb = null;
    }
  });

  it('sanitizes zero-width integer literals, escapes reserved Verilog gate names, and filters stale override/parameter ports', () => {
    expect(sanitizeVerilogZeroWidthLiterals("assign q = 0'b1; wire [9:0] x = 10'b0;")).toBe(
      "assign q = 1'b1; wire [9:0] x = 10'b0;"
    );
    expect(sanitizeVerilogIdentifier('not', 'ip')).toBe('ip_not');
    expect(sanitizeVerilogModuleSource("module not(input a, output y); assign y = 0'b1 ^ a; endmodule")).toContain(
      "module ip_not(input a, output y); assign y = 1'b1 ^ a; endmodule"
    );

    const proj = structuredClone(INITIAL_PROJECTS[0]) as FpgaProject;
    proj.nodes = [
      { id: 'n-brd', blockId: 'board_colorlight_5a75e', instanceName: 'brd', x: 0, y: 0, parameterValues: {} },
      {
        id: 'n-cnt',
        blockId: 'ice_prescalern',
        instanceName: 'u_pre',
        x: 200,
        y: 0,
        parameterValues: { N: 22 },
        portsOverride: [
          { id: 'clk_in', name: 'clk_in', direction: 'input', width: 1, type: 'clock' },
          { id: 'N', name: 'N', direction: 'input', width: 8, type: 'bus' }, // parameter pseudo-port
          { id: 'stale_port', name: 'stale_port', direction: 'input', width: 1, type: 'bit' }, // stale port
          { id: 'clk_out', name: 'clk_out', direction: 'output', width: 1, type: 'clock' },
        ],
      },
    ];
    proj.wires = [
      { id: 'w1', sourceNodeId: 'n-brd', sourcePortId: 'clk_25m', targetNodeId: 'n-cnt', targetPortId: 'clk_in' },
    ];
    const topV = generateTopVerilog(proj);
    expect(topV).toContain('.clk_in(');
    expect(topV).toContain('.N(22)');
    expect(topV).not.toContain('.N(8\'d0)');
    expect(topV).not.toContain('.stale_port(');
  });

  it('builds dynamic Colorlight / Icestudio-compatible openFPGALoader args and classifies hardware failure modes', () => {
    const autoArgs = buildColorlightFlashArgs({
      mode: 'sram',
      cable: 'auto',
      freqHz: 100000,
      pins: '1:2:0:3',
      cableIndex: 0,
      boardsSupport: { colorlight5a75e: true, colorlight: false },
    });
    expect(autoArgs.args).toEqual([
      '-b',
      'colorlight-5a-75e',
      '--pins',
      '1:2:0:3',
      '--freq',
      '100000',
      '--cable-index',
      '0',
      'design.bit',
    ]);

    const icestudioArgs = buildColorlightFlashArgs({
      mode: 'flash',
      cable: 'auto',
      icestudioCompat: true,
      boardsSupport: { colorlight5a75e: true, colorlight: false },
    });
    expect(icestudioArgs.args).toEqual([
      '-c',
      'ft2232',
      '--fpga-part',
      'LFE5U-25F-6BG256C',
      '--freq',
      '100000',
      '-f',
      'design.bit',
    ]);

    expect(validateFlashOptionsInput({ pins: 'bad-pins' }).valid).toBe(false);
    expect(validateFlashOptionsInput({ cable: 'ft2232; rm -rf /' }).valid).toBe(false);

    const tdoStuck = classifyOpenFpgaLoaderOutput(['Jtag: TDO is stuck at 0']);
    expect(tdoStuck.status).toBe('tdo_stuck_0');
    expect(tdoStuck.hints[0].code).toBe('tdo_stuck_0');

    const busy = classifyOpenFpgaLoaderOutput(['unable to claim usb device']);
    expect(busy.status).toBe('device_busy');

    const corruptId = classifyOpenFpgaLoaderOutput(['idcode = 0x60400202']);
    expect(corruptId.status).toBe('wrong_idcode');
    expect(corruptId.hints[0].detail).toContain('0x41111043');

    const goodId = classifyOpenFpgaLoaderOutput(['index 0: idcode 0x41111043', 'manufacturer Lattice']);
    expect(goodId.status).toBe('detected_ecp5');
  });

  it('guards insertBuildJob against FK constraint crashes and exposes /api/toolchain/doctor & /api/toolchain/detect', async () => {
    const handle = createDatabase(':memory:');
    closeDb = handle.close;
    const repo = createRepository(handle);
    const app = createApp(repo);
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // Repository rejects unknown projectId cleanly before hitting raw SqliteError
    expect(() =>
      repo.insertBuildJob({
        id: 'job_orphan',
        projectId: 'non_existent_project',
        action: 'verify',
        runner: 'host-toolchain',
        status: 'error',
        targetFreqMhz: 50,
        achievedFreqMhz: null,
        lutsUsed: null,
        ebrUsed: null,
        pllUsed: null,
        wnsNs: null,
        tnsNs: null,
        bitstreamBytes: null,
        logs: { yosys: [], nextpnr: [], ecppack: [], openFPGALoader: [] },
        createdAt: new Date().toISOString(),
      })
    ).toThrow(/does not exist/);

    const docRes = await fetch(`${baseUrl}/api/toolchain/doctor`);
    expect(docRes.status).toBe(200);
    const doc = (await docRes.json()) as {
      available: boolean;
      resolvedPaths: Record<string, string | null>;
      boardsSupport: { colorlight5a75e: boolean; fallbackMode: boolean };
      hints: Array<{ code: string }>;
    };
    expect(typeof doc.available).toBe('boolean');
    expect(doc.resolvedPaths).toHaveProperty('yosys');
    expect(doc.resolvedPaths).toHaveProperty('openFPGALoader');

    const statusRes = await fetch(`${baseUrl}/api/toolchain/status`);
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as { doctor?: unknown };
    expect(statusJson.doctor).toBeDefined();

    const detectRes = await fetch(`${baseUrl}/api/toolchain/detect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cable: 'ft2232', freqHz: 100000 }),
    });
    expect([200, 503]).toContain(detectRes.status);
    const detectJson = (await detectRes.json()) as {
      status: string;
      expectedIdcode: string;
      hints: Array<{ code: string }>;
    };
    expect(detectJson.expectedIdcode).toBe('0x41111043');
    expect(Array.isArray(detectJson.hints)).toBe(true);

    // Invalid flash options rejected cleanly even when verifying/flashing
    const flashRes = await fetch(`${baseUrl}/api/toolchain/flash`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: 'unknown_proj', pins: 'bad' }),
    });
    expect([400, 404, 503]).toContain(flashRes.status);

    // Verify endpoint returns 404 (not raw SqliteError 500) or 503 cleanly for unknown project
    const verifyRes = await fetch(`${baseUrl}/api/toolchain/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: 'missing_proj_xyz', files: { 'top.v': 'module top(); endmodule' } }),
    });
    expect([404, 503]).toContain(verifyRes.status);
  });

  it('matches q3k/chubby75 hardware_V6.0.md and hardware_V7.1.md port pinouts 1:1', async () => {
    const { COLORLIGHT_BOARDS } = await import('../src/data/boards');
    const v6 = COLORLIGHT_BOARDS['v6.0'];
    expect(v6.oscPin).toBe('P6');
    expect(v6.led1Pin).toBe('T6');
    expect(v6.key1Pin).toBe('R7');
    expect(v6.phyModel).toContain('RTL8211FD');
    expect(v6.jtagPins.map((j) => `${j.header}:${j.signal}`)).toEqual([
      'J27:TCK',
      'J31:TMS',
      'J32:TDI',
      'J30:TDO',
      'J33:3.3V',
      'J34:GND',
    ]);

    // Check J1..J16 edge headers against hardware_V6.0.md
    const v6ById = Object.fromEntries(v6.hub75Headers.map((h) => [h.id, h.pins]));
    expect(v6ById.J1).toEqual({
      r0: 'C4', g0: 'D4', b0: 'E4', r1: 'D3', g1: 'E3', b1: 'F4',
      a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4',
    });
    expect(v6ById.J8).toEqual({
      r0: 'P7', g0: 'M7', b0: 'P8', r1: 'R8', g1: 'M8', b1: 'M9',
      a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4',
    });
    expect(v6ById.J9).toEqual({
      r0: 'P11', g0: 'N11', b0: 'M11', r1: 'T13', g1: 'R12', b1: 'R13',
      a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4',
    });
    expect(v6ById.J16).toEqual({
      r0: 'G14', g0: 'G13', b0: 'F12', r1: 'F13', g1: 'F14', b1: 'E14',
      a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4',
    });

    // Check v7.1 differences against hardware_V7.1.md
    const v7 = COLORLIGHT_BOARDS['v7.1'];
    expect(v7.led1Pin).toBe('P11');
    expect(v7.key1Pin).toBe('M13');
    expect(v7.phyModel).toContain('B50612D');
    const v7ById = Object.fromEntries(v7.hub75Headers.map((h) => [h.id, h.pins]));
    expect(v7ById.J1).toEqual({
      r0: 'F3', g0: 'F1', b0: 'G3', r1: 'G2', g1: 'H3', b1: 'H5',
      a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12',
    });
    expect(v7ById.J16).toEqual({
      r0: 'G13', g0: 'G12', b0: 'E15', r1: 'F14', g1: 'F13', b1: 'C13',
      a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12',
    });
  });

  it('validates /api/toolchain/stage inputs and persists per-stage build jobs (synthesis, pnr, bitstream)', async () => {
    const handle = createDatabase(':memory:');
    closeDb = handle.close;
    const repo = createRepository(handle);
    const app = createApp(repo);
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // Reject unsupported stage name
    const badStageRes = await fetch(`${baseUrl}/api/toolchain/stage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stage: 'invalid_stage', projectId: INITIAL_PROJECTS[0].id }),
    });
    expect(badStageRes.status).toBe(400);

    // Reject non-existent project cleanly
    const missingProjRes = await fetch(`${baseUrl}/api/toolchain/stage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stage: 'synthesis',
        projectId: 'non_existent_proj_999',
        files: { 'top.v': 'module top(); endmodule' },
      }),
    });
    expect(missingProjRes.status).toBe(404);

    // Valid stage request returns 200 (toolchain installed) or 503 (toolchain missing)
    const bundle = buildProjectSourceBundle(INITIAL_PROJECTS[0]);
    for (const stage of ['synthesis', 'pnr', 'bitstream'] as const) {
      const stageRes = await fetch(`${baseUrl}/api/toolchain/stage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stage,
          projectId: INITIAL_PROJECTS[0].id,
          freq: 50,
          pkg: 'CABGA256',
          speedGrade: '6',
          files: bundle,
        }),
      });
      expect([200, 503]).toContain(stageRes.status);
    }

    // Record per-stage build jobs in SQLite
    for (const action of ['synthesis', 'pnr', 'bitstream'] as const) {
      const postJob = await fetch(`${baseUrl}/api/projects/${INITIAL_PROJECTS[0].id}/builds`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          runner: 'preflight',
          status: 'success',
          targetFreqMhz: 50,
          logs: {
            yosys: action === 'synthesis' ? ['[PASS] Yosys pre-flight OK'] : [],
            nextpnr: action === 'pnr' ? ['[PASS] LPF constraints OK'] : [],
            ecppack: action === 'bitstream' ? ['[PRE-FLIGHT] Ready for ecppack'] : [],
            openFPGALoader: [],
          },
        }),
      });
      expect(postJob.status).toBe(201);
    }

    const buildsRes = await fetch(`${baseUrl}/api/projects/${INITIAL_PROJECTS[0].id}/builds`);
    const buildsJson = (await buildsRes.json()) as { builds: Array<{ action: string }> };
    expect(buildsJson.builds.map((b) => b.action)).toEqual(
      expect.arrayContaining(['synthesis', 'pnr', 'bitstream'])
    );

    // Streaming mode request returns 200 application/x-ndjson (if toolchain installed) or 503 (if missing)
    const streamRes = await fetch(`${baseUrl}/api/toolchain/stage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
      body: JSON.stringify({
        stage: 'synthesis',
        projectId: INITIAL_PROJECTS[0].id,
        freq: 50,
        pkg: 'CABGA256',
        speedGrade: '6',
        files: bundle,
        stream: true,
      }),
    });
    expect([200, 503]).toContain(streamRes.status);
    if (streamRes.status === 200) {
      expect(streamRes.headers.get('content-type')).toContain('application/x-ndjson');
      const bodyText = await streamRes.text();
      expect(bodyText).toContain('"type":"done"');
    }
  });

  it('resolves official YosysHQ OSS CAD Suite release assets for Linux (x64/arm64) and Windows (x64)', async () => {
    const { resolveOssCadPlatformPrefix, selectReleaseAsset } = await import('../scripts/install-oss-cad.mjs');

    expect(resolveOssCadPlatformPrefix('linux', 'x64')).toBe('oss-cad-suite-linux-x64-');
    expect(resolveOssCadPlatformPrefix('linux', 'arm64')).toBe('oss-cad-suite-linux-arm64-');
    expect(resolveOssCadPlatformPrefix('win32', 'x64')).toBe('oss-cad-suite-windows-x64-');

    const mockAssets = [
      {
        name: 'oss-cad-suite-linux-x64-20260101.tgz',
        browser_download_url: 'https://example.com/oss-cad-suite-linux-x64-20260101.tgz',
      },
      {
        name: 'oss-cad-suite-windows-x64-20260101.exe',
        browser_download_url: 'https://example.com/oss-cad-suite-windows-x64-20260101.exe',
      },
      {
        name: 'oss-cad-suite-windows-x64-20260101.tgz',
        browser_download_url: 'https://example.com/oss-cad-suite-windows-x64-20260101.tgz',
      },
    ];

    expect(selectReleaseAsset(mockAssets, 'linux', 'x64').name).toBe('oss-cad-suite-linux-x64-20260101.tgz');
    // Prefers .tgz on Windows when both .tgz and .exe exist, falls back to .exe when only .exe exists
    expect(selectReleaseAsset(mockAssets, 'win32', 'x64').name).toBe('oss-cad-suite-windows-x64-20260101.tgz');
    expect(selectReleaseAsset([mockAssets[1]], 'win32', 'x64').name).toBe('oss-cad-suite-windows-x64-20260101.exe');
  });
});

describe('Vivado-Grade Net-Aware Orthogonal Wire Router', () => {
  function assertValidRouting(
    label: string,
    wires: WireRouterInput[],
    rects: NodeRect[],
    autoRoute: boolean
  ) {
    const routed = routeSchematicWires(wires, rects, { autoRoute });
    expect(routed.wires).toHaveLength(wires.length);

    interface Seg {
      netKey: string;
      wireId: string;
      ax: number;
      ay: number;
      bx: number;
      by: number;
    }
    const allSegs: Seg[] = [];

    for (const rw of routed.wires) {
      expect(rw.pts.length, `${label} wire ${rw.id} has < 2 pts`).toBeGreaterThanOrEqual(2);
      // Mandatory 1-grid (20px) straight horizontal escape out of output pin and into input pin
      const [sx0, sy0] = rw.pts[0];
      const [sx1, sy1] = rw.pts[1];
      expect(
        sy1 === sy0 && sx1 >= sx0 + SCHEMATIC_GRID_SIZE,
        `${label} wire ${rw.id} (${rw.netKey}) violates output 20px escape: (${sx0},${sy0})->(${sx1},${sy1})`
      ).toBe(true);
      const [tx0, ty0] = rw.pts[rw.pts.length - 2];
      const [tx1, ty1] = rw.pts[rw.pts.length - 1];
      expect(
        ty0 === ty1 && tx0 <= tx1 - SCHEMATIC_GRID_SIZE,
        `${label} wire ${rw.id} (${rw.netKey}) violates input 20px escape: (${tx0},${ty0})->(${tx1},${ty1})`
      ).toBe(true);
      for (const [px, py] of rw.pts) {
        expect(
          px % SCHEMATIC_GRID_SIZE === 0 && py % SCHEMATIC_GRID_SIZE === 0,
          `${label} wire ${rw.id} (${rw.netKey}) off-grid vertex (${px},${py})`
        ).toBe(true);
      }
      for (let i = 0; i < rw.pts.length - 1; i++) {
        const [ax, ay] = rw.pts[i];
        const [bx, by] = rw.pts[i + 1];
        expect(
          ax === bx || ay === by,
          `${label} wire ${rw.id} non-orthogonal segment (${ax},${ay})->(${bx},${by})`
        ).toBe(true);
        if (ax === bx && ay === by) continue;

        // Check zero interior block crossing
        for (const r of rects) {
          if (ax === bx) {
            const minY = Math.min(ay, by);
            const maxY = Math.max(ay, by);
            const crosses = ax > r.x1 && ax < r.x2 && maxY > r.y1 && minY < r.y2;
            expect(
              crosses,
              `${label} wire ${rw.id} (${rw.netKey}) crosses block ${r.id} vertically at x=${ax} y=[${minY},${maxY}] rect=(${r.x1},${r.y1},${r.x2},${r.y2})`
            ).toBe(false);
          } else {
            const minX = Math.min(ax, bx);
            const maxX = Math.max(ax, bx);
            const crosses = ay > r.y1 && ay < r.y2 && maxX > r.x1 && minX < r.x2;
            expect(
              crosses,
              `${label} wire ${rw.id} (${rw.netKey}) crosses block ${r.id} horizontally at y=${ay} x=[${minX},${maxX}] rect=(${r.x1},${r.y1},${r.x2},${r.y2})`
            ).toBe(false);
          }
        }

        allSegs.push({ netKey: rw.netKey, wireId: rw.id, ax, ay, bx, by });
      }
    }

    for (const j of routed.junctions) {
      expect(
        j.x % SCHEMATIC_GRID_SIZE === 0 && j.y % SCHEMATIC_GRID_SIZE === 0,
        `${label} junction off-grid (${j.x},${j.y}) for ${j.netKey}`
      ).toBe(true);
    }

    // Check zero collinear overlap between distinct nets
    for (let i = 0; i < allSegs.length; i++) {
      const a = allSegs[i];
      const aHoriz = a.ay === a.by;
      for (let j = i + 1; j < allSegs.length; j++) {
        const b = allSegs[j];
        if (a.netKey === b.netKey) continue;
        const bHoriz = b.ay === b.by;
        if (aHoriz !== bHoriz) continue;
        if (aHoriz) {
          if (a.ay !== b.ay) continue;
          const overlap = Math.min(Math.max(a.ax, a.bx), Math.max(b.ax, b.bx)) - Math.max(Math.min(a.ax, a.bx), Math.min(b.ax, b.bx));
          expect(
            overlap > 0,
            `${label} horizontal collinear overlap y=${a.ay} len=${overlap} between ${a.netKey} (${a.wireId}) and ${b.netKey} (${b.wireId})`
          ).toBe(false);
        } else {
          if (a.ax !== b.ax) continue;
          const overlap = Math.min(Math.max(a.ay, a.by), Math.max(b.ay, b.by)) - Math.max(Math.min(a.ay, a.by), Math.min(b.ay, b.by));
          expect(
            overlap > 0,
            `${label} vertical collinear overlap x=${a.ax} len=${overlap} between ${a.netKey} (${a.wireId}) and ${b.netKey} (${b.wireId})`
          ).toBe(false);
        }
      }
    }

    // Check zero kissing corners / fake 4-way '+' / fake T-junctions between distinct nets
    for (const rw of routed.wires) {
      for (let i = 1; i < rw.pts.length - 1; i++) {
        const [bx, by] = rw.pts[i];
        for (const s of allSegs) {
          if (s.netKey === rw.netKey) continue;
          const onH = s.ay === s.by && s.ay === by && bx >= Math.min(s.ax, s.bx) && bx <= Math.max(s.ax, s.bx);
          const onV = s.ax === s.bx && s.ax === bx && by >= Math.min(s.ay, s.by) && by <= Math.max(s.ay, s.by);
          expect(
            onH || onV,
            `${label} corner collision at (${bx},${by}): bend of ${rw.netKey} (${rw.id}) touches ${s.netKey} (${s.wireId}) [(${s.ax},${s.ay})->(${s.bx},${s.by})]`
          ).toBe(false);
        }
      }
    }

    return routed;
  }

  function buildRouterInputsFromProject(proj: FpgaProject): { rects: NodeRect[]; wires: WireRouterInput[] } {
    const nodesById = new Map(proj.nodes.map((n) => [n.id, n]));
    const outCount = new Map<string, Map<string, number>>();
    const inCount = new Map<string, Map<string, number>>();
    for (const w of proj.wires) {
      if (!outCount.has(w.sourceNodeId)) outCount.set(w.sourceNodeId, new Map());
      const om = outCount.get(w.sourceNodeId)!;
      if (!om.has(w.sourcePortId)) om.set(w.sourcePortId, om.size);

      if (!inCount.has(w.targetNodeId)) inCount.set(w.targetNodeId, new Map());
      const im = inCount.get(w.targetNodeId)!;
      if (!im.has(w.targetPortId)) im.set(w.targetPortId, im.size);
    }

    const rects: NodeRect[] = proj.nodes.map((n) => {
      const ins = inCount.get(n.id)?.size ?? 0;
      const outs = outCount.get(n.id)?.size ?? 0;
      const h = getSchematicNodeHeight(Math.max(ins, 4), Math.max(outs, 4));
      return {
        id: n.id,
        x1: Math.round(n.x),
        y1: Math.round(n.y),
        x2: Math.round(n.x + SCHEMATIC_NODE_WIDTH),
        y2: Math.round(n.y + h),
      };
    });

    const baseOffsetY = SCHEMATIC_HEADER_HEIGHT + SCHEMATIC_BODY_PAD_TOP + SCHEMATIC_PORT_ROW_HEIGHT / 2;
    const wires: WireRouterInput[] = [];
    for (const w of proj.wires) {
      const sn = nodesById.get(w.sourceNodeId);
      const tn = nodesById.get(w.targetNodeId);
      if (!sn || !tn) continue;
      const si = outCount.get(sn.id)?.get(w.sourcePortId) ?? 0;
      const ti = inCount.get(tn.id)?.get(w.targetPortId) ?? 0;
      wires.push({
        id: w.id,
        netKey: `${w.sourceNodeId}:${w.sourcePortId}`,
        sourceNodeId: w.sourceNodeId,
        sourcePortId: w.sourcePortId,
        targetNodeId: w.targetNodeId,
        targetPortId: w.targetPortId,
        p1: {
          x: sn.x + SCHEMATIC_NODE_WIDTH + SCHEMATIC_PORT_STUB_LEN,
          y: sn.y + baseOffsetY + si * SCHEMATIC_PORT_ROW_HEIGHT,
          direction: 'output',
        },
        p2: {
          x: tn.x - SCHEMATIC_PORT_STUB_LEN,
          y: tn.y + baseOffsetY + ti * SCHEMATIC_PORT_ROW_HEIGHT,
          direction: 'input',
        },
        isBus: w.sourcePortId.includes('data') || w.sourcePortId.includes('addr') || w.sourcePortId.includes('rgb'),
      });
    }
    return { rects, wires };
  }

  it('routes all starter templates with zero block crossings and zero inter-net collinear overlaps (Auto Route ON & OFF)', () => {
    for (const proj of INITIAL_PROJECTS) {
      const { rects, wires } = buildRouterInputsFromProject(proj);
      assertValidRouting(`${proj.id} [ON]`, wires, rects, true);
      assertValidRouting(`${proj.id} [OFF]`, wires, rects, false);
    }
  });

  it('routes 03. Ring of four DFFs.ice cleanly with shared-net T-junction dots and zero overlaps', () => {
    const sample = SAMPLE_ICE_FILES['03. Ring of four DFFs.ice'];
    const parsed = parseIceFile(sample.filename, JSON.stringify(sample.json));
    const proj = migrateIceToEcp5WithReport(parsed, {
      targetRevision: 'v8.2',
      clockMode: 'direct_25m',
      autoLpfHub75: false,
      groupHierarchy: true,
    }).project;
    proj.nodes = computeCompactTidyLayout(proj.nodes, proj.wires, () => 180, SCHEMATIC_NODE_WIDTH);

    // Vivado IP Integrator style: keep sequential ring in ONE straight left-to-right spine (NO awkward row folding)
    // with LED outputs aligned symmetrically on the top lane and CONST -> Heartbeat aligned on the bottom lane.
    const uniqueXs = Array.from(new Set(proj.nodes.map((n) => n.x))).sort((a, b) => a - b);
    expect(uniqueXs.length).toBe(6);
    expect(uniqueXs[0]).toBe(40);
    uniqueXs.forEach((xVal) => expect(xVal % SCHEMATIC_GRID_SIZE).toBe(0));

    const posOf = (id: string) => proj.nodes.find((n) => n.id === id)!;
    const clk = posOf('ice-sys-clk');
    const d0 = posOf('dff-0');
    const d1 = posOf('dff-1');
    const d2 = posOf('dff-2');
    const d3 = posOf('dff-3');
    const uNot = posOf('not-0');
    const l0 = posOf('led-0');
    const l1 = posOf('led-1');
    const l2 = posOf('led-2');
    const l3 = posOf('led-3');
    const c500 = posOf('const-500');
    const hb = posOf('hb-0');

    // Main horizontal spine: strictly left-to-right on the exact same Y baseline
    expect(clk.x).toBeLessThan(d0.x);
    expect(d0.x).toBeLessThan(d1.x);
    expect(d1.x).toBeLessThan(d2.x);
    expect(d2.x).toBeLessThan(d3.x);
    expect(d3.x).toBeLessThan(uNot.x);
    expect(clk.y).toBe(d0.y);
    expect(d0.y).toBe(d1.y);
    expect(d1.y).toBe(d2.y);
    expect(d2.y).toBe(d3.y);
    expect(d3.y).toBe(uNot.y);

    // Top lane: all LEDs aligned on the same Y strictly above the spine
    expect(l0.y).toBeLessThan(d0.y);
    expect(l0.y).toBe(l1.y);
    expect(l1.y).toBe(l2.y);
    expect(l2.y).toBe(l3.y);

    // Bottom lane: CONST 500 -> Heartbeat aligned on the same Y strictly below the spine
    expect(c500.y).toBeGreaterThan(d0.y);
    expect(c500.y).toBe(hb.y);
    expect(c500.x).toBeLessThan(hb.x);

    const { rects, wires } = buildRouterInputsFromProject(proj);
    const routedOn = assertValidRouting('ring_dffs [ON]', wires, rects, true);
    assertValidRouting('ring_dffs [OFF]', wires, rects, false);
    // Global clk_25m & tic fanouts should produce crisp T-junction branch dots
    expect(routedOn.junctions.length).toBeGreaterThanOrEqual(2);
  });

  it('allocates distinct 20px grid-snapped vertical tracks in a dense 6-net adjacent-column corridor', () => {
    // Mirrors the close-up TOP_LOGIC -> dp16kd_bram_4k corridor (colStep=480, NODE_WIDTH=300, stub=20 => 6 exact 20px grid tracks)
    const rects: NodeRect[] = [
      { id: 'left', x1: 40, y1: 100, x2: 340, y2: 300 },
      { id: 'right', x1: 520, y1: 160, x2: 820, y2: 360 },
    ];
    const wires: WireRouterInput[] = [
      { id: 'w1', netKey: 'left:wea', sourceNodeId: 'left', sourcePortId: 'wea', targetNodeId: 'right', targetPortId: 'wea', p1: { x: 360, y: 160, direction: 'output' }, p2: { x: 500, y: 220, direction: 'input' }, isBus: false },
      { id: 'w2', netKey: 'left:addr', sourceNodeId: 'left', sourcePortId: 'addr', targetNodeId: 'right', targetPortId: 'addr', p1: { x: 360, y: 180, direction: 'output' }, p2: { x: 500, y: 240, direction: 'input' }, isBus: true },
      { id: 'w3', netKey: 'left:wdata', sourceNodeId: 'left', sourcePortId: 'wdata', targetNodeId: 'right', targetPortId: 'dina', p1: { x: 360, y: 200, direction: 'output' }, p2: { x: 500, y: 260, direction: 'input' }, isBus: true },
      { id: 'w4', netKey: 'left:rgb', sourceNodeId: 'left', sourcePortId: 'rgb', targetNodeId: 'right', targetPortId: 'rgb', p1: { x: 360, y: 220, direction: 'output' }, p2: { x: 500, y: 280, direction: 'input' }, isBus: true },
      { id: 'w5', netKey: 'left:sync', sourceNodeId: 'left', sourcePortId: 'sync', targetNodeId: 'right', targetPortId: 'sync', p1: { x: 360, y: 240, direction: 'output' }, p2: { x: 500, y: 300, direction: 'input' }, isBus: true },
      { id: 'w6', netKey: 'left:clk', sourceNodeId: 'left', sourcePortId: 'clk', targetNodeId: 'right', targetPortId: 'clka', p1: { x: 360, y: 260, direction: 'output' }, p2: { x: 500, y: 200, direction: 'input' }, isBus: false },
    ];

    const routed = assertValidRouting('dense_corridor [ON]', wires, rects, true);
    assertValidRouting('dense_corridor [OFF]', wires, rects, false);

    // Every single net must have a unique primary vertical trunk X coordinate separated by >= 20px on exact grid lines
    const vXs = routed.wires.map((rw) => {
      let bestX = -1;
      let bestLen = -1;
      for (let i = 0; i < rw.pts.length - 1; i++) {
        const [ax, ay] = rw.pts[i];
        const [bx, by] = rw.pts[i + 1];
        if (ax === bx) {
          const len = Math.abs(by - ay);
          if (len > bestLen) {
            bestLen = len;
            bestX = ax;
          }
        }
      }
      return bestX;
    });
    const sortedXs = [...vXs].sort((a, b) => a - b);
    expect(new Set(sortedXs).size).toBe(6);
    for (let i = 0; i < sortedXs.length - 1; i++) {
      expect(sortedXs[i + 1] - sortedXs[i]).toBeGreaterThanOrEqual(SCHEMATIC_GRID_SIZE);
    }
  });

  it('maps real Icestudio blocks to valid HardwareSymbols, preserves 32-bit dep ports & underscore params, and aligns bands cleanly', () => {
    const sample = SAMPLE_ICE_FILES['03. Ring of four DFFs.ice'];
    const parsed = parseIceFile(sample.filename, JSON.stringify(sample.json));
    const report = migrateIceToEcp5WithReport(parsed, {
      targetRevision: 'v8.2',
      clockMode: 'direct_25m',
      autoLpfHub75: false,
      groupHierarchy: true,
    });
    const proj = report.project;

    const validSymbols = new Set([
      'board_pcb', 'sine_pll', 'chip_logic', 'riscv_cpu', 'vex_cpu', 'bram_cylinder',
      'led_matrix', 'pullup_switch', 'serial_led', 'uart_arrows', 'reset_sync',
      'timer_regs', 'clk_div', 'pwm_waves', 'quad_enc', 'fifo_queue', 'rom_table',
      'dma_arrows', 'dsp_mult', 'fir_taps', 'dds_nco', 'cordic_axes', 'crossbar_matrix',
      'axi_bridge', 'rj45_eth', 'mdio_shift', 'can_bus', 'sd_card', 'spi_lines',
      'i2c_tristate', 'tristate_buf', 'buffer_triangle', 'video_sync', 'hdmi_tmds',
      'neopixel_chain', 'ila_wave', 'watchdog_clock', 'gate_and', 'gate_or', 'gate_xor',
      'gate_not', 'mux_2_1', 'ff_block', 'counter_block', 'seven_seg', 'info_note',
      'code_block', 'bit_const',
    ]);

    for (const node of proj.nodes) {
      if (node.symbolKeyOverride) {
        expect(validSymbols.has(node.symbolKeyOverride), `Invalid symbol key: ${node.symbolKeyOverride}`).toBe(true);
      }
      expect(node.x % 20).toBe(0);
      expect(node.y % 20).toBe(0);
    }

    const byId = (id: string) => proj.nodes.find((n) => n.id === id)!;
    expect(byId('ice-sys-clk').symbolKeyOverride).toBe('sine_pll');
    expect(byId('dff-0').symbolKeyOverride).toBe('ff_block');
    expect(byId('dff-0').colorThemeOverride).toBe('orange');
    expect(byId('not-0').symbolKeyOverride).toBe('gate_not');
    expect(byId('const-500').symbolKeyOverride).toBe('bit_const');
    expect(byId('const-500').colorThemeOverride).toBe('gold');
    expect(byId('hb-0').symbolKeyOverride).toBe('pwm_waves');
    expect(byId('hb-0').colorThemeOverride).toBe('gold');

    // Sibling DFFs + NOT share exact same horizontal band Y and >=480px column spacing
    expect(byId('dff-0').y).toBe(byId('dff-1').y);
    expect(byId('dff-1').y).toBe(byId('dff-2').y);
    expect(byId('dff-2').y).toBe(byId('dff-3').y);
    expect(byId('dff-3').y).toBe(byId('not-0').y);
    expect(byId('dff-1').x - byId('dff-0').x).toBeGreaterThanOrEqual(SCHEMATIC_NODE_WIDTH + SCHEMATIC_PORT_STUB_LEN * 2 + 80);
    // Constant sits horizontally aligned directly left of its target
    expect(byId('const-500').y).toBe(byId('hb-0').y);
    expect(byId('hb-0').x - byId('const-500').x).toBeGreaterThanOrEqual(SCHEMATIC_NODE_WIDTH + SCHEMATIC_PORT_STUB_LEN * 2 + 80);

    // Imported layout routes cleanly with zero block crossings & zero overlaps
    const { rects, wires } = buildRouterInputsFromProject(proj);
    assertValidRouting('imported_ring_dffs [ON]', wires, rects, true);

    // Real Icestudio dependency with size/range 32-bit ports and underscore numeric parameter
    const busDepIce = JSON.stringify({
      version: '1.2',
      package: { name: 'Bus_Param_Test' },
      design: {
        board: 'alhambra-ii',
        graph: {
          blocks: [
            { id: 'c500', type: 'basic.constant', position: { x: 100, y: 100 }, data: { name: '', value: '500', local: false } },
            { id: 'hb', type: 'dep_heart', position: { x: 260, y: 100 }, data: {} },
            { id: 'led0', type: 'basic.output', position: { x: 460, y: 100 }, data: { name: 'LED', pins: [{ index: '0', name: 'LED0', value: '45' }] } },
          ],
          wires: [
            { source: { block: 'c500', port: 'constant-out' }, target: { block: 'hb', port: 'ms' } },
            { source: { block: 'hb', port: 'out' }, target: { block: 'led0', port: 'in' } },
          ],
        },
      },
      dependencies: {
        dep_heart: {
          version: '1.2',
          package: { name: 'Heart-tic-ms-32bits' },
          design: {
            board: 'alhambra-ii',
            graph: {
              blocks: [
                { id: 'clk', type: 'basic.input', position: { x: 0, y: 0 }, data: { name: 'clk', clock: true } },
                { id: 'fparam', type: 'basic.constant', position: { x: 100, y: 0 }, data: { name: 'F', value: '12_000_000', local: false } },
                { id: 'mparam', type: 'basic.constant', position: { x: 100, y: 60 }, data: { name: 'ms', value: '1', local: false } },
                { id: 'out', type: 'basic.output', position: { x: 300, y: 0 }, data: { name: 'out' } },
                { id: 'sub', type: 'dep_bus32', position: { x: 200, y: 0 }, data: {} },
              ],
              wires: [
                { source: { block: 'clk', port: 'out' }, target: { block: 'sub', port: 'clk' } },
                { source: { block: 'sub', port: 'n' }, target: { block: 'out', port: 'in' } },
              ],
            },
          },
        },
        dep_bus32: {
          version: '1.2',
          package: { name: 'Delay-32bits' },
          design: {
            board: 'alhambra-ii',
            graph: {
              blocks: [
                { id: 'clk', type: 'basic.input', position: { x: 0, y: 0 }, data: { name: 'clk', clock: true } },
                { id: 'tin', type: 'basic.input', position: { x: 0, y: 60 }, data: { name: 'T', range: '[31:0]', size: 32 } },
                { id: 'nout', type: 'basic.output', position: { x: 300, y: 0 }, data: { name: 'n', range: '[31:0]', size: 32 } },
                { id: 'code', type: 'basic.code', position: { x: 140, y: 20 }, data: { code: 'assign n = T;', ports: { in: [{ name: 'clk' }, { name: 'T', size: 32 }], out: [{ name: 'n', size: 32 }] } } },
              ],
              wires: [
                { source: { block: 'clk', port: 'out' }, target: { block: 'code', port: 'clk' } },
                { source: { block: 'tin', port: 'out' }, target: { block: 'code', port: 'T' } },
                { source: { block: 'code', port: 'n' }, target: { block: 'nout', port: 'in' } },
              ],
            },
          },
        },
      },
    });
    const parsedBus = parseIceFile('bus_param.ice', busDepIce);
    const busReport = migrateIceToEcp5WithReport(parsedBus, {
      targetRevision: 'v8.2',
      clockMode: 'direct_25m',
      autoLpfHub75: false,
      groupHierarchy: true,
    });
    const hbNode = busReport.project.nodes.find((n) => n.id === 'hb')!;
    expect(hbNode.parameterValues.F).toBe(12000000);
    expect(hbNode.customVerilog).toContain('parameter integer F = 12000000');
    expect(hbNode.customVerilog).toContain('input  wire [31:0] T');
    expect(hbNode.customVerilog).toContain('output wire [31:0] n');
    expect(busReport.project.nodes.find((n) => n.id === 'led0')!.titleOverride).toContain('LED0');
  });

  it('rejects dragging two blocks below minimum corridor spacing based on net count and allows pulling cramped blocks apart', () => {
    expect(computeMinCorridorGap(0)).toBe(60);
    expect(computeMinCorridorGap(1)).toBe(80);
    expect(computeMinCorridorGap(3)).toBe(120);
    expect(computeMinCorridorGap(6)).toBe(180);

    const others = [
      { id: 'clk', x1: 40, y1: 300, x2: 340, y2: 440, label: 'clk_25m' },
      { id: 'not0', x1: 2240, y1: 300, x2: 2540, y2: 440, label: 'u_not' },
      { id: 'hb0', x1: 920, y1: 520, x2: 1220, y2: 660, label: 'Heartbeat' },
    ];
    const wires = [
      { sourceNodeId: 'clk', sourcePortId: 'out', targetNodeId: 'dff0', targetPortId: 'clk' },
      { sourceNodeId: 'clk', sourcePortId: 'out', targetNodeId: 'hb0', targetPortId: 'clk' },
      { sourceNodeId: 'not0', sourcePortId: 'q', targetNodeId: 'dff0', targetPortId: 'd' },
      { sourceNodeId: 'hb0', sourcePortId: 'out', targetNodeId: 'dff0', targetPortId: 'load' },
    ];

    // Trying to push dff0 from x=460 -> x=440 (gap 100 < 120 for 3 distinct nets) MUST be rejected and clamped at 460
    const blocked = constrainDraggedNodePosition('dff0', 440, 300, 460, 300, 300, 140, others, wires);
    expect(blocked.blocked).toBe(true);
    expect(blocked.x).toBe(460);
    expect(blocked.violation?.netCount).toBe(3);
    expect(blocked.violation?.requiredGap).toBe(120);

    // Pulling dff0 right to x=500 is always allowed
    const allowedAway = constrainDraggedNodePosition('dff0', 500, 300, 460, 300, 300, 140, others, wires);
    expect(allowedAway.blocked).toBe(false);
    expect(allowedAway.x).toBe(500);

    // Starting from an already-cramped state (x=440), dragging closer (420) is blocked while pulling apart (460) is allowed
    const crampedCloser = constrainDraggedNodePosition('dff0', 420, 300, 440, 300, 300, 140, others, wires);
    expect(crampedCloser.blocked).toBe(true);
    expect(crampedCloser.x).toBe(440);
    const crampedApart = constrainDraggedNodePosition('dff0', 460, 300, 440, 300, 300, 140, others, wires);
    expect(crampedApart.blocked).toBe(false);
    expect(crampedApart.x).toBe(460);

    // Unconnected facing blocks still preserve minimum 60px gap so pin glyphs never overlap
    const unconnected = constrainDraggedNodePosition('b2', 360, 300, 440, 300, 300, 140, [others[0]], []);
    expect(unconnected.blocked).toBe(true);
    expect(unconnected.x).toBe(400);
    expect(unconnected.violation?.requiredGap).toBe(60);
  });

  it('lays out 05. Multiplexer 2-1.ice compactly with strict left-to-right flow, symmetric gates, and zero routing violations', () => {
    const muxIce = JSON.stringify({
      version: '1.2',
      package: { name: '05. Multiplexer 2-1', version: '1.0', description: 'Mux 2:1 implemented with logic gates' },
      design: {
        board: 'alhambra-ii',
        graph: {
          blocks: [
            { id: 'in-btn', type: 'basic.input', data: { name: 'PUSHBUTTON', pins: [{ index: '0', name: 'SW1', value: '0' }], virtual: false }, position: { x: -40, y: 120 } },
            { id: 'btn-tic', type: 'btntic', data: {}, position: { x: 140, y: 100 } },
            { id: 'tff', type: 'tff', data: {}, position: { x: 340, y: 100 } },
            { id: 'not', type: 'not', data: {}, position: { x: 540, y: 310 } },
            { id: 'const-500', type: 'basic.constant', data: { name: '500', value: '500', local: false }, position: { x: 220, y: 270 } },
            { id: 'hb', type: 'hearttic', data: {}, position: { x: 200, y: 400 } },
            { id: 'bit-1', type: 'bit1', data: {}, position: { x: 200, y: 540 } },
            { id: 'and-1', type: 'and', data: {}, position: { x: 700, y: 360 } },
            { id: 'and-2', type: 'and', data: {}, position: { x: 700, y: 520 } },
            { id: 'or-1', type: 'or', data: {}, position: { x: 880, y: 440 } },
            { id: 'out-led', type: 'basic.output', data: { name: 'LED', pins: [{ index: '0', name: 'LED0', value: '0' }], virtual: false }, position: { x: 1060, y: 440 } },
          ],
          wires: [
            { source: { block: 'in-btn', port: 'out' }, target: { block: 'btn-tic', port: 'pin' } },
            { source: { block: 'btn-tic', port: 'Press' }, target: { block: 'tff', port: 't' } },
            { source: { block: 'tff', port: 'q' }, target: { block: 'not', port: 'a' } },
            { source: { block: 'tff', port: 'q' }, target: { block: 'and-2', port: 'b' } },
            { source: { block: 'not', port: 'q' }, target: { block: 'and-1', port: 'a' } },
            { source: { block: 'const-500', port: 'constant-out' }, target: { block: 'hb', port: 'ms' } },
            { source: { block: 'hb', port: 'out' }, target: { block: 'and-1', port: 'b' } },
            { source: { block: 'bit-1', port: 'out' }, target: { block: 'and-2', port: 'a' } },
            { source: { block: 'and-1', port: 'out' }, target: { block: 'or-1', port: 'a' } },
            { source: { block: 'and-2', port: 'out' }, target: { block: 'or-1', port: 'b' } },
            { source: { block: 'or-1', port: 'out' }, target: { block: 'out-led', port: 'in' } },
          ],
        },
      },
      dependencies: {
        btntic: { package: { name: 'Button-tic' }, design: { graph: { blocks: [{ id: 'p1', type: 'basic.input', data: { name: 'clk' } }, { id: 'p2', type: 'basic.input', data: { name: 'pin' } }, { id: 'p3', type: 'basic.output', data: { name: 'Press' } }, { id: 'c1', type: 'basic.code', data: { ports: { in: [{ name: 'clk' }, { name: 'pin' }], out: [{ name: 'Press' }] }, code: 'assign Press = pin;' } }], wires: [] } } },
        tff: { package: { name: 'TFF-verilog' }, design: { graph: { blocks: [{ id: 'p1', type: 'basic.input', data: { name: 'clk' } }, { id: 'p2', type: 'basic.input', data: { name: 't' } }, { id: 'p3', type: 'basic.output', data: { name: 'q' } }, { id: 'c1', type: 'basic.code', data: { ports: { in: [{ name: 'clk' }, { name: 't' }], out: [{ name: 'q' }] }, code: 'always @(posedge clk) if (t) q <= ~q;' } }], wires: [] } } },
        not: { package: { name: 'NOT' }, design: { graph: { blocks: [{ id: 'p1', type: 'basic.input', data: { name: 'a' } }, { id: 'p2', type: 'basic.output', data: { name: 'q' } }, { id: 'c1', type: 'basic.code', data: { ports: { in: [{ name: 'a' }], out: [{ name: 'q' }] }, code: 'assign q = ~a;' } }], wires: [] } } },
        hearttic: { package: { name: 'Simplified-Heart-tic-ms-32bits' }, design: { graph: { blocks: [{ id: 'p1', type: 'basic.input', data: { name: 'clk' } }, { id: 'p2', type: 'basic.constant', data: { name: 'ms', value: '500' } }, { id: 'p3', type: 'basic.output', data: { name: 'out' } }, { id: 'c1', type: 'basic.code', data: { ports: { in: [{ name: 'clk' }], out: [{ name: 'out' }] }, params: [{ name: 'ms' }], code: 'assign out = clk;' } }], wires: [] } } },
        bit1: { package: { name: 'Bit-1' }, design: { graph: { blocks: [{ id: 'p1', type: 'basic.output', data: { name: 'out' } }, { id: 'c1', type: 'basic.code', data: { ports: { in: [], out: [{ name: 'out' }] }, code: "assign out = 1'b1;" } }], wires: [] } } },
        and: { package: { name: 'AND' }, design: { graph: { blocks: [{ id: 'p1', type: 'basic.input', data: { name: 'a' } }, { id: 'p2', type: 'basic.input', data: { name: 'b' } }, { id: 'p3', type: 'basic.output', data: { name: 'out' } }, { id: 'c1', type: 'basic.code', data: { ports: { in: [{ name: 'a' }, { name: 'b' }], out: [{ name: 'out' }] }, code: 'assign out = a & b;' } }], wires: [] } } },
        or: { package: { name: 'OR' }, design: { graph: { blocks: [{ id: 'p1', type: 'basic.input', data: { name: 'a' } }, { id: 'p2', type: 'basic.input', data: { name: 'b' } }, { id: 'p3', type: 'basic.output', data: { name: 'out' } }, { id: 'c1', type: 'basic.code', data: { ports: { in: [{ name: 'a' }, { name: 'b' }], out: [{ name: 'out' }] }, code: 'assign out = a | b;' } }], wires: [] } } },
      },
    });
    const parsed = parseIceFile('05. Multiplexer 2-1.ice', muxIce);
    const report = migrateIceToEcp5WithReport(parsed, {
      targetRevision: 'v8.2',
      clockMode: 'direct_25m',
      autoLpfHub75: false,
      groupHierarchy: true,
    });
    const proj = report.project;
    const byId = (id: string) => proj.nodes.find((n) => n.id === id)!;

    // Strict left-to-right forward progression (zero backward U-turns on dataflow)
    expect(byId('in-btn').x).toBeLessThan(byId('btn-tic').x);
    expect(byId('btn-tic').x).toBeLessThan(byId('tff').x);
    expect(byId('tff').x).toBeLessThan(byId('not').x);
    expect(byId('not').x).toBeLessThan(byId('and-1').x);
    expect(byId('and-1').x).toBeLessThan(byId('or-1').x);
    expect(byId('or-1').x).toBeLessThan(byId('out-led').x);
    // ALAP right-packing keeps AND_1 & AND_2 aligned and feeder chains adjacent
    expect(byId('and-1').x).toBe(byId('and-2').x);
    expect(byId('const-500').x).toBeLessThan(byId('hb').x);
    expect(byId('hb').x).toBe(byId('not').x);
    expect(byId('bit-1').x).toBe(byId('not').x);
    // Preserve vertical branch order and symmetric gate centering
    expect(byId('and-1').y).toBeLessThan(byId('and-2').y);
    expect(byId('in-btn').y).toBe(byId('btn-tic').y);
    expect(byId('btn-tic').y).toBe(byId('tff').y);
    expect(byId('tff').y).toBe(byId('not').y);
    expect(byId('const-500').y).toBe(byId('hb').y);
    expect(byId('or-1').y).toBe(byId('out-led').y);
    expect(byId('or-1').y).toBe((byId('and-1').y + byId('and-2').y) / 2);
    expect(byId('and-1').y).toBe((byId('not').y + byId('hb').y) / 2);

    const { rects, wires } = buildRouterInputsFromProject(proj);
    assertValidRouting('imported_mux_2_1 [ON]', wires, rects, true);
  });
});

describe('Bidirectional Pin Synchronization (Board Pin Planner <-> Canvas)', () => {
  function loadRingProject(): FpgaProject {
    const sample = SAMPLE_ICE_FILES['03. Ring of four DFFs.ice'];
    const parsed = parseIceFile(sample.filename, JSON.stringify(sample.json));
    return migrateIceToEcp5WithReport(parsed, {
      targetRevision: 'v8.2',
      clockMode: 'direct_25m',
      autoLpfHub75: false,
      groupHierarchy: true,
    }).project;
  }

  it('syncs pin site edits, signal renames, buffer metadata, and PLL clock pin from Pin Planner to Canvas', () => {
    let proj = loadRingProject();
    // 4-LED design maps ALL outputs to HUB75 J1 (never mixing T6 + J1)
    expect(proj.pins.find((p) => p.signalName === 'led')!.physicalPin).toBe('C4');
    expect(proj.pins.find((p) => p.signalName === 'led_1')!.physicalPin).toBe('D4');
    expect(proj.pins.find((p) => p.signalName === 'led_2')!.physicalPin).toBe('E4');
    expect(proj.pins.find((p) => p.signalName === 'led_3')!.physicalPin).toBe('D3');
    expect(proj.pins.some((p) => p.physicalPin === 'T6')).toBe(false);
    expect(getUnusedPins(proj)).toEqual([]);

    const ledPin = proj.pins.find((p) => p.signalName === 'led')!;
    // Change LED pin from C4 (HUB75 J1.R0) to T6 (Direct LED1) and back to E3 (HUB75 J1.G1)
    proj = updatePinAssignmentSynced(proj, ledPin.id, 'physicalPin', 't6');
    let updatedLedPin = proj.pins.find((p) => p.id === ledPin.id)!;
    let ledNode = proj.nodes.find((n) => n.id === 'led-0')!;
    expect(updatedLedPin.physicalPin).toBe('T6');
    expect(updatedLedPin.connector).toBe('LED1');
    expect(updatedLedPin.bufferType).toBe('Direct (DATA_LED-)');
    expect(updatedLedPin.isHub75).toBe(false);
    expect(ledNode.parameterValues.PIN).toBe('T6');
    expect(ledNode.titleOverride).toContain('[T6]');

    proj = updatePinAssignmentSynced(proj, ledPin.id, 'physicalPin', 'e3');
    updatedLedPin = proj.pins.find((p) => p.id === ledPin.id)!;
    ledNode = proj.nodes.find((n) => n.id === 'led-0')!;
    expect(updatedLedPin.physicalPin).toBe('E3');
    expect(updatedLedPin.connector).toBe('HUB75 J1');
    expect(updatedLedPin.bufferType).toBe('Buffered (74HC245)');
    expect(updatedLedPin.isHub75).toBe(true);
    expect(ledNode.parameterValues.PIN).toBe('E3');
    expect(ledNode.titleOverride).toContain('[E3]');
    expect(resolveLiveNodeHeader(ledNode, 'Output', proj.pins)).toContain('[E3]');

    // Rename signal in Pin Planner -> propagates to Canvas SIGNAL/SIGNALS/instanceName
    proj = updatePinAssignmentSynced(proj, ledPin.id, 'signalName', 'led_main');
    const renamedNode = proj.nodes.find((n) => n.id === 'led-0')!;
    expect(renamedNode.parameterValues.SIGNAL).toBe('led_main');
    expect(renamedNode.parameterValues.SIGNALS).toBe('led_main');
    expect(renamedNode.instanceName).toBe('led_main');

    // Changing clk_25m physical pin also syncs PLL clkinPin and clock block header
    const clkPin = proj.pins.find((p) => p.id === 'pin_sysclk')!;
    proj = updatePinAssignmentSynced(proj, clkPin.id, 'physicalPin', 'A8');
    const clkNode = proj.nodes.find((n) => n.id === 'ice-sys-clk')!;
    expect(proj.pllConfig.clkinPin).toBe('A8');
    expect(clkNode.parameterValues.PIN).toBe('A8');
    expect(clkNode.titleOverride).toContain('[A8]');
  });

  it('syncs Canvas Inspector PIN/SIGNAL edits back to Board Pin Planner, LPF, and buffer metadata', () => {
    let proj = loadRingProject();
    // Move led-1 from C4 (HUB75 J1) to T6 (Direct LED1) and rename to status_led from Canvas
    proj = updateNodePinSynced(proj, 'led-1', { pin: 't6', signal: 'status_led' });
    const node = proj.nodes.find((n) => n.id === 'led-1')!;
    const pin = proj.pins.find((p) => p.id === 'pin_led-1_0')!;
    expect(node.parameterValues.PIN).toBe('T6');
    expect(node.parameterValues.SIGNAL).toBe('status_led');
    expect(node.titleOverride).toContain('[T6]');
    expect(pin.physicalPin).toBe('T6');
    expect(pin.signalName).toBe('status_led');
    expect(pin.isHub75).toBe(false);
    expect(pin.bufferType).toBe('Direct (DATA_LED-)');
    expect(generateLpfContent(proj)).toContain('LOCATE COMP "status_led" SITE "T6";');
  });

  it('reconciles stale drifted projects on hydration (e.g. Pin Planner C4/D4/E4/D3 vs stale Canvas T6)', () => {
    const proj = loadRingProject();
    const drifted: FpgaProject = {
      ...proj,
      pins: proj.pins.map((p) => {
        if (p.signalName === 'led') return { ...p, physicalPin: 'C4', bufferType: 'Direct (LED1)', isHub75: false };
        if (p.signalName === 'led_1') return { ...p, physicalPin: 'D4' };
        if (p.signalName === 'led_2') return { ...p, physicalPin: 'E4' };
        if (p.signalName === 'led_3') return { ...p, physicalPin: 'D3' };
        return p;
      }),
    };
    const reconciled = syncCanvasNodesFromPins(drifted);
    expect(reconciled.nodes.find((n) => n.id === 'led-0')!.parameterValues.PIN).toBe('C4');
    expect(reconciled.nodes.find((n) => n.id === 'led-0')!.titleOverride).toContain('[C4]');
    expect(reconciled.nodes.find((n) => n.id === 'led-1')!.parameterValues.PIN).toBe('D4');
    expect(reconciled.nodes.find((n) => n.id === 'led-2')!.parameterValues.PIN).toBe('E4');
    expect(reconciled.nodes.find((n) => n.id === 'led-3')!.parameterValues.PIN).toBe('D3');
    const fixedLedPin = reconciled.pins.find((p) => p.signalName === 'led')!;
    expect(fixedLedPin.bufferType).toBe('Buffered (74HC245)');
    expect(fixedLedPin.isHub75).toBe(true);
  });

  it('keeps Pin Planner synchronized when adding/deleting I/O blocks and switching PCB revision', () => {
    let proj = loadRingProject();
    const initPinCount = proj.pins.length;

    proj = ensurePinForAddedNode(proj, {
      id: 'new_out',
      blockId: 'ice_output_pin',
      instanceName: 'user_led',
      x: 400,
      y: 400,
      parameterValues: { SIGNAL: 'user_led', PIN: 'F4' },
    });
    expect(proj.pins.length).toBe(initPinCount + 1);
    expect(proj.pins.find((p) => p.id === 'pin_new_out_0')?.physicalPin).toBe('F4');

    proj = removePinsForDeletedNode(proj, 'new_out');
    expect(proj.pins.length).toBe(initPinCount);

    // Adding an extra output without explicit PIN allocates an unused HUB75 J1 pin (never duplicating T6)
    proj = ensurePinForAddedNode(proj, {
      id: 'new_auto_out',
      blockId: 'ice_output_pin',
      instanceName: 'extra_led',
      x: 420,
      y: 420,
      parameterValues: { SIGNAL: 'extra_led' },
    });
    expect(proj.pins.find((p) => p.id === 'pin_new_auto_out_0')?.physicalPin).toBe('E3');
    expect(proj.pins.find((p) => p.id === 'pin_new_auto_out_0')?.isHub75).toBe(true);
    proj = removePinsForDeletedNode(proj, 'new_auto_out');
    expect(proj.pins.length).toBe(initPinCount);

    // Switching v8.2 -> v7.1 remaps HUB75 J1.R0 C4 -> F3 and J1.G0 D4 -> F1 without losing imported signals
    proj = switchBoardRevisionSynced(proj, 'v7.1', getDefaultPinsForRevision('v7.1'));
    expect(proj.boardRevision).toBe('v7.1');
    expect(proj.nodes.find((n) => n.id === 'led-0')!.parameterValues.PIN).toBe('F3');
    expect(proj.nodes.find((n) => n.id === 'led-0')!.titleOverride).toContain('[F3]');
    expect(proj.nodes.find((n) => n.id === 'led-1')!.parameterValues.PIN).toBe('F1');
    expect(proj.pins.some((p) => p.signalName === 'led')).toBe(true);

    // Composite board block bindings resolve live pins
    const soc = INITIAL_PROJECTS.find((p) => p.id === 'proj-blinky-uart') || INITIAL_PROJECTS[0];
    const boardNode = soc.nodes.find((n) => n.blockId === 'board_colorlight_5a75e');
    if (boardNode) {
      const bindings = getLinkedPinBindingsForNode(boardNode, soc.pins);
      expect(bindings.find((b) => b.portId === 'clk_25m')?.pin?.physicalPin).toBe('P6');
    }
  });
});

describe('Verilog Parameter Synchronization', () => {
  it('updates PrescalerN parameter N cleanly in valid Verilog-2001 and syncs direct RTL edits back', () => {
    const def = getIpBlock('ice_prescalern')!;
    expect(def).toBeDefined();

    const v20 = applyParameterValuesToVerilog(def.verilogModule, { N: 20 }, def.parameters);
    expect(v20).toContain('parameter integer N = 20');
    expect(v20).not.toContain('parameter integer N = 22');
    expect(parseVerilogModule(v20).errors).toEqual([]);
    expect(parseVerilogModule(v20).parameters.find((p) => p.name === 'N')?.defaultValue).toBe(20);

    const v28 = applyParameterValuesToVerilog(v20, { N: 28 }, def.parameters);
    expect(v28).toContain('parameter integer N = 28');
    expect(extractParameterValuesFromVerilog(v28, def.parameters)).toEqual({ N: 28 });

    // Comments mentioning parameter must never be rewritten
    const commented = `// parameter integer N = 99\n${def.verilogModule}`;
    const updatedCommented = applyParameterValuesToVerilog(commented, { N: 16 }, def.parameters);
    expect(updatedCommented).toContain('// parameter integer N = 99');
    expect(updatedCommented).toContain('parameter integer N = 16');
  });

  it('formats boolean and string/memfile parameter values as valid Verilog literals', () => {
    const sample = `module test_mod #(
  parameter [0:0] INI = 1'b0,
  parameter INIT_FILE = "",
  parameter MODE = "FAST"
) (input wire clk);
endmodule`;
    const params = [
      { name: 'INI', type: 'boolean' as const, defaultValue: false, description: '' },
      { name: 'INIT_FILE', type: 'memfile' as const, defaultValue: '', description: '' },
      { name: 'MODE', type: 'string' as const, defaultValue: 'FAST', description: '' },
    ];
    const next = applyParameterValuesToVerilog(
      sample,
      { INI: true, INIT_FILE: 'boot.hex', MODE: 'SAFE' },
      params
    );
    expect(next).toContain("parameter [0:0] INI = 1'b1");
    expect(next).toContain('parameter INIT_FILE = "boot.hex"');
    expect(next).toContain('parameter MODE = "SAFE"');
    expect(parseVerilogModule(next).errors).toEqual([]);
    expect(extractParameterValuesFromVerilog(next, params)).toEqual({
      INI: true,
      INIT_FILE: 'boot.hex',
      MODE: 'SAFE',
    });
  });

  it('keeps fifo_async_2kx16 DEPTH default aligned with its RTL and all catalog parameterized modules synced', () => {
    const fifo = getIpBlock('fifo_async_2kx16')!;
    expect(fifo.parameters.find((p) => p.name === 'DEPTH')?.defaultValue).toBe(2048);
    expect(fifo.verilogModule).toContain('parameter integer DEPTH = 2048');
    expect(fifo.verilogModule).toContain('localparam integer ADDR_W = $clog2(DEPTH);');
    expect(fifo.verilogModule).toContain('reg [15:0] mem [0:DEPTH-1];');

    const skipIds = new Set(['ice_input_pin', 'ice_output_pin', 'ice_constant', 'basic_info']);
    for (const block of getAllCatalogBlocks()) {
      if (!block.parameters?.length || skipIds.has(block.id)) continue;
      for (const p of block.parameters) {
        const nextVal =
          p.type === 'number'
            ? Number(p.defaultValue) + 7
            : p.type === 'boolean'
            ? !Boolean(p.defaultValue)
            : 'SYNC_CHECK';
        const updated = applyParameterValuesToVerilog(
          block.verilogModule,
          { [p.name]: nextVal },
          block.parameters
        );
        expect(
          updated,
          `Expected ${block.id}.${p.name} to update in Verilog source`
        ).not.toBe(block.verilogModule);
      }
    }
  });

  it('converts unguarded iCE40 SB_IO/SB_GB primitives and $ceil localparams cleanly for Yosys ECP5', () => {
    const rawIcePath = 'public/assets/aistudio/Paste_December_26__2026_-_7_31PM_11f2fac0';
    const rawIce = fs.readFileSync(rawIcePath, 'utf8');
    const parsed = parseIceFile('05. Multiplexer 2-1.ice', rawIce);
    const report = migrateIceToEcp5WithReport(parsed, {
      targetRevision: 'v8.2',
      clockMode: 'direct_25m',
      autoLpfHub75: false,
      groupHierarchy: true,
    });

    // v8.2 hardware-verified button pin is R7 (matching v6.0/v8.0); single-LED Mux 2-1 keeps strictly 3 pins
    expect(COLORLIGHT_BOARDS['v8.2'].key1Pin).toBe('R7');
    expect(COLORLIGHT_BOARDS['v8.2'].j19Pins.some((p) => p.pin === 'R7')).toBe(true);
    expect(report.project.pins).toHaveLength(3);
    expect(report.project.pins.find((p) => p.signalName === 'clk_25m')?.physicalPin).toBe('P6');
    expect(report.project.pins.find((p) => p.signalName === 'pushbutton')?.physicalPin).toBe('R7');
    expect(report.project.pins.find((p) => p.signalName === 'led')?.physicalPin).toBe('T6');
    expect(report.project.pins.some((p) => p.signalName.startsWith('hub75_'))).toBe(false);

    // Optional spare HUB75 pins are detected by getUnusedPins for 1-click cleanup
    const reportWithSpare = migrateIceToEcp5WithReport(parsed, {
      targetRevision: 'v8.2',
      clockMode: 'direct_25m',
      autoLpfHub75: true,
      groupHierarchy: true,
    });
    expect(reportWithSpare.project.pins).toHaveLength(13);
    expect(getUnusedPins(reportWithSpare.project)).toHaveLength(10);

    const bundle = buildProjectSourceBundle(report.project);
    const lpf = bundle['colorlight_5a75e.lpf'];
    expect(lpf).toContain('LOCATE COMP "pushbutton" SITE "R7";');
    expect(lpf).toContain('IOBUF PORT "pushbutton" IO_TYPE=LVCMOS33 PULLMODE=UP;');

    for (const [relPath, content] of Object.entries(bundle)) {
      if (!relPath.endsWith('.v')) continue;
      expect(
        detectUnmappedIce40Primitives(content),
        `Expected zero unmapped iCE40 primitives in ${relPath}`
      ).toEqual([]);
    }

    const buttonTic = bundle['ip/button_tic.v'];
    expect(buttonTic).toContain('module pull_upx1');
    expect(buttonTic).toContain('parameter integer ON = 0');
    expect(buttonTic).toContain('assign o = i;');

    const heart = bundle['ip/simplified_heart_ms_32bits.v'];
    expect(heart).not.toContain('$ceil(1.0e-3');
    expect(heart).toContain('((F / 1000) * MS)');

    expect(report.warnings.some((w) => w.includes('SB_IO'))).toBe(true);
    expect(report.warnings.some((w) => w.includes('12000000') && w.includes('25000000'))).toBe(true);

    const preflight = verifyProjectPreflight(report.project);
    expect(preflight.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(preflight.passed).toBe(true);

    // Ensure already-imported legacy projects with raw SB_IO in customVerilog are converted at bundle generation
    const legacyProject: FpgaProject = {
      ...report.project,
      nodes: [
        {
          id: 'legacy_pu',
          blockId: 'ice_module',
          instanceName: 'legacy_pullup',
          x: 100,
          y: 100,
          parameterValues: { ON: 1 },
          customVerilog: `module legacy_pullup #(
  parameter integer ON = 1
) (
  input  wire i,
  output wire o
);
  SB_IO #(
    .PIN_TYPE(6'b1010_01),
    .PULLUP(ON)
  ) input_pin (
    .PACKAGE_PIN(i),
    .D_IN_0(o),
    .OUTPUT_ENABLE(1'b0),
    .D_OUT_0(1'b0)
  );
endmodule`,
        },
      ],
      wires: [],
    };
    const legacyBundle = buildProjectSourceBundle(legacyProject);
    expect(detectUnmappedIce40Primitives(legacyBundle['ip/legacy_pullup.v'])).toEqual([]);
    expect(legacyBundle['ip/legacy_pullup.v']).toContain('assign o = i;');

    // Preserve SB_IO inside `ifdef __ICESTORM__ (e.g. ice_pull_up_ice40)
    const crossArch = getIpBlock('ice_pull_up_ice40')!.verilogModule;
    expect(translateIce40PrimitivesForEcp5(crossArch).code).toBe(crossArch);
    expect(detectUnmappedIce40Primitives(crossArch)).toEqual([]);

    // Output-only, bidir SB_IO, and SB_GB translation
    const sbOut = translateIce40PrimitivesForEcp5(
      `SB_IO #(.PIN_TYPE(6'b0110_01)) u_out (.PACKAGE_PIN(p), .D_OUT_0(d), .OUTPUT_ENABLE(oe));`
    ).code;
    expect(sbOut).toContain("assign p = (oe) ? d : 1'bz;");

    const sbBidir = translateIce40PrimitivesForEcp5(
      `SB_IO #(.PIN_TYPE(6'b1010_01)) u_io (.PACKAGE_PIN(p), .D_IN_0(din), .D_OUT_0(dout), .OUTPUT_ENABLE(oe));`
    ).code;
    expect(sbBidir).toContain("assign p = (oe) ? dout : 1'bz;");
    expect(sbBidir).toContain('assign din = p;');

    const sbGb = translateIce40PrimitivesForEcp5(
      `SB_GB u_gb (.USER_SIGNAL_TO_GLOBAL_BUFFER(raw_clk), .GLOBAL_BUFFER_OUTPUT(gclk));`
    ).code;
    expect(sbGb).toContain('assign gclk = raw_clk;');
  });

  it('provides unique grouped board pin location labels and valid enum option lists across catalog blocks', () => {
    const groupsV82 = getGroupedBoardPinChoices('v8.2');
    const seen = new Set<string>();
    for (const g of groupsV82) {
      for (const opt of g.options) {
        expect(seen.has(opt.pin), `Duplicate pin ball ${opt.pin}`).toBe(false);
        seen.add(opt.pin);
      }
    }
    expect(describePinLocation('v8.2', 'R7')).toContain('Onboard Button');
    expect(describePinLocation('v8.2', 'T6')).toContain('Onboard LED1');
    expect(describePinLocation('v8.2', 'P6')).toContain('Onboard Clock');
    expect(describePinLocation('v8.2', 'C4')).toContain('HUB75 J1 · Pin 1 (R0)');
    expect(describePinLocation('v8.2', 'M3')).toContain('Pin 13 (CLK');
    expect(describePinLocation('v7.1', 'M13')).toContain('Onboard Button');
    expect(describePinLocation('v7.1', 'P11')).toContain('Onboard LED1');

    // Every parameter with options[] must include its own defaultValue
    const checkedIds = [
      'ice_prescalern',
      'ice_debouncer',
      'iceserial_tx_sys',
      'jedi_i2c',
      'jedi_servo_pwm_8bits',
      'fifo_async_2kx16',
      'hub75_led_matrix_driver',
      'uart_rx_tx_fifo',
      'spi_master_fifo',
      'basic_memory',
    ];
    for (const id of checkedIds) {
      const def = getIpBlock(id)!;
      expect(def, `Missing block ${id}`).toBeDefined();
      const optionParams = def.parameters.filter((p) => p.options && p.options.length > 0);
      expect(optionParams.length, `Expected option list params on ${id}`).toBeGreaterThan(0);
      for (const p of optionParams) {
        expect(
          p.options!.includes(String(p.defaultValue)),
          `${id}.${p.name} defaultValue ${p.defaultValue} missing from options`
        ).toBe(true);
      }
    }
  });

  it('deduplicates shared submodules across ip/*.v files in 01. Blinking Fixed Led.ice (no Yosys re-definition error)', () => {
    const rawIcePath = 'public/assets/aistudio/Paste_December_26__2026_-_8_47PM_a69163b4';
    const rawIce = fs.readFileSync(rawIcePath, 'utf8');
    const parsed = parseIceFile('01. Blinking Fixed Led.ice', rawIce);
    const report = migrateIceToEcp5WithReport(parsed, {
      targetRevision: 'v8.2',
      clockMode: 'direct_25m',
      autoLpfHub75: false,
      groupHierarchy: true,
    });

    const bundle = buildProjectSourceBundle(report.project);
    const moduleOwners = new Map<string, string[]>();
    const moduleDeclRe = /(?:^|\n)\s*module\s+([a-zA-Z_][a-zA-Z0-9_$]*)\b/g;

    for (const [relPath, content] of Object.entries(bundle)) {
      if (!relPath.endsWith('.v')) continue;
      expect(
        detectUnmappedIce40Primitives(content),
        `Expected zero unmapped iCE40 primitives in ${relPath}`
      ).toEqual([]);
      moduleDeclRe.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = moduleDeclRe.exec(content)) !== null) {
        const owners = moduleOwners.get(match[1]) || [];
        owners.push(relPath);
        moduleOwners.set(match[1], owners);
      }
    }

    for (const [modName, owners] of moduleOwners.entries()) {
      expect(
        owners,
        `Module \\${modName} should be defined exactly once, found in: ${owners.join(', ')}`
      ).toHaveLength(1);
    }

    // Primary top-level block stays in its canonical file while parent skips duplicate copy
    expect(moduleOwners.get('tff_verilog')).toEqual(['ip/tff_verilog.v']);
    expect(bundle['ip/simplified_heart_ms_32bits.v']).not.toMatch(/\bmodule\s+tff_verilog\b/);
    expect(bundle['Makefile']).toContain('$(wildcard ip/*.v)');

    const preflight = verifyProjectPreflight(report.project);
    expect(preflight.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(preflight.passed).toBe(true);

    // Edge case: a unit whose only module was already emitted by another unit must be skipped completely
    const wrapperProject: FpgaProject = {
      ...report.project,
      nodes: [
        {
          id: 'n_parent',
          blockId: 'ice_module',
          instanceName: 'parent_wrap',
          x: 0,
          y: 0,
          parameterValues: {},
          customVerilog: `module parent_wrap (input wire a, output wire y);
  shared_leaf u0 (.a(a), .y(y));
endmodule

module shared_leaf (input wire a, output wire y);
  assign y = ~a;
endmodule`,
        },
        {
          id: 'n_leaf',
          blockId: 'ice_module',
          instanceName: 'shared_leaf_1',
          x: 200,
          y: 0,
          parameterValues: {},
          customVerilog: `module shared_leaf (input wire a, output wire y);
  assign y = ~a;
endmodule`,
        },
        {
          id: 'n_dup_alias',
          blockId: 'ice_module',
          instanceName: 'dup_alias',
          x: 400,
          y: 0,
          parameterValues: {},
          customVerilog: `module shared_helper (input wire x, output wire z);
  assign z = x;
endmodule`,
        },
        {
          id: 'n_parent_2',
          blockId: 'ice_module',
          instanceName: 'parent_wrap_2',
          x: 600,
          y: 0,
          parameterValues: {},
          customVerilog: `module parent_wrap_2 (input wire x, output wire z);
  shared_helper u1 (.x(x), .z(z));
endmodule

module shared_helper (input wire x, output wire z);
  assign z = x;
endmodule`,
        },
      ],
      wires: [],
    };
    const wrapBundle = buildProjectSourceBundle(wrapperProject);
    const wrapOwners = new Map<string, string[]>();
    for (const [relPath, content] of Object.entries(wrapBundle)) {
      if (!relPath.endsWith('.v')) continue;
      moduleDeclRe.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = moduleDeclRe.exec(content)) !== null) {
        const owners = wrapOwners.get(match[1]) || [];
        owners.push(relPath);
        wrapOwners.set(match[1], owners);
      }
    }
    expect(wrapOwners.get('shared_leaf')).toEqual(['ip/shared_leaf.v']);
    expect(wrapOwners.get('shared_helper')).toEqual(['ip/shared_helper.v']);
    expect(wrapBundle['ip/parent_wrap.v']).not.toMatch(/\bmodule\s+shared_leaf\b/);
    expect(wrapBundle['ip/parent_wrap_2.v']).not.toMatch(/\bmodule\s+shared_helper\b/);
  });

  it('imports, lays out, comments in Verilog, and round-trip exports Icestudio basic.info Markdown notes', () => {
    const markdownNoteIce = JSON.stringify({
      version: '1.2',
      package: { name: '', version: '', description: '', author: '', image: '' },
      design: {
        board: 'alhambra-ii',
        graph: {
          blocks: [
            {
              id: 'efeb667d-ef29-4efd-b931-cd79118041b4',
              type: 'basic.info',
              data: {
                info: '# Markdown example\n\nThis is an example of an information block written in markdown  \nJust doble-click on this note to edit it  \n\n## Font styles\n\nIn markdown you can write in **bold** or *italic* font very easily  \n\n### unordered\n\n* Item 1\n* Item 2\n  * Item 2a\n  * Item 2b\n\n### ordered\n\n1. Item 1\n1. Item 2\n1. Item 3\n   1. Item 3a\n   1. Item 3b\n   2. Item 3c\n',
                readonly: true,
              },
              position: { x: 56, y: -8 },
              size: { width: 616, height: 536 },
            },
          ],
          wires: [],
        },
      },
      dependencies: {},
    });

    const parsed = parseIceFile('markdown_note.ice', markdownNoteIce);
    const { project } = migrateIceToEcp5WithReport(parsed, {
      targetRevision: 'v8.2',
      clockMode: 'direct_25m',
      autoLpfHub75: false,
      groupHierarchy: true,
    });

    expect(project.nodes).toHaveLength(1);
    const note = project.nodes[0];
    expect(note.blockId).toBe('basic_info');
    expect(note.width).toBe(620);
    expect(note.height).toBe(540);
    expect(String(note.parameterValues.INFO)).toContain('# Markdown example');
    expect(String(note.parameterValues.INFO)).toContain('**bold**');

    // No Verilog synthesis module emitted for basic_info; top.v only gets safe // comments
    const bundle = buildProjectSourceBundle(project);
    expect(Object.keys(bundle).filter((k) => k.startsWith('ip/'))).toEqual([]);
    expect(bundle['top.v']).toContain('// Note (note_1): # Markdown example');
    expect(bundle['top.v']).toContain('//     * Item 2a');

    // Round-trip export preserves native Icestudio basic.info format & dimensions
    const exported = exportProjectToIceJson(project);
    expect(exported.design.graph.blocks).toHaveLength(1);
    expect(exported.design.graph.blocks[0].type).toBe('basic.info');
    expect(exported.design.graph.blocks[0].size).toEqual({ width: 620, height: 540 });
    expect(exported.design.graph.blocks[0].data?.readonly).toBe(true);
    expect(exported.design.graph.blocks[0].data?.info).toContain('### ordered');

    // Re-importing exported JSON restores note width, height, and Markdown text
    const reParsed = parseIceFile('markdown_note_rt.ice', JSON.stringify(exported));
    const reProj = migrateIceToEcp5WithReport(reParsed, {
      targetRevision: 'v8.2',
      clockMode: 'direct_25m',
      autoLpfHub75: false,
      groupHierarchy: true,
    }).project;
    expect(reProj.nodes[0].blockId).toBe('basic_info');
    expect(reProj.nodes[0].width).toBe(620);
    expect(reProj.nodes[0].height).toBe(540);

    // Tidy layout keeps notes cleanly above hardware blocks
    const mixed = computeCompactTidyLayout(
      [
        {
          id: 'hw_1',
          blockId: 'ice_bit_1',
          instanceName: 'bit1',
          x: 40,
          y: 40,
          parameterValues: {},
        },
        note,
      ],
      [],
      () => 120
    );
    const laidNote = mixed.find((n) => n.id === note.id)!;
    const laidHw = mixed.find((n) => n.id === 'hw_1')!;
    expect(laidHw.y).toBeGreaterThanOrEqual(laidNote.y + (laidNote.height || 0));
  });

  it('lints Verilog source in real time for typos, undeclared signals, missing semicolons, delimiters, and invalid literals with zero catalog false positives', () => {
    // 1. Clean ice_code_1 example produces zero diagnostics
    const cleanCode = `module ice_code_1 (
  output wire o3,
  output wire o2,
  output wire o1,
  output wire o0
);
  //-- Assigning individual bits
  assign o3 = 0;
  assign o2 = 1;
  assign o1 = 1;
  assign o0 = 0;
endmodule`;
    expect(lintVerilogSource(cleanCode)).toEqual([]);

    // 2. Misspelled keywords & port modifiers
    const typoDiags = lintVerilogSource(`moduel ice_code_1 (
  ouptut wrie o3,
  output wire o2,
);
  asign o3 = 0;
endmoduel`);
    expect(typoDiags.some((d) => d.line === 1 && d.suggestion === 'module')).toBe(true);
    expect(typoDiags.some((d) => d.line === 2 && d.suggestion === 'output')).toBe(true);
    expect(typoDiags.some((d) => d.line === 2 && d.suggestion === 'wire')).toBe(true);
    expect(typoDiags.some((d) => d.line === 5 && d.suggestion === 'assign')).toBe(true);
    expect(typoDiags.some((d) => d.line === 6 && d.suggestion === 'endmodule')).toBe(true);

    // 3. Trailing comma, missing semicolon, non-blocking in assign, invalid literal, undeclared signal typo hint
    const semanticDiags = lintVerilogSource(`module test_err (
  input  wire clk_in,
  output wire led_out,
);
  reg r_state;
  assign clk_in = 1'b0;
  assign r_state = 1'b1;
  assign led_out <= 1'b2;
  assign led_out = clk_inn
endmodule`);
    expect(semanticDiags.some((d) => d.code === 'trailing-comma' && d.line === 3)).toBe(true);
    expect(semanticDiags.some((d) => d.code === 'assign-to-input' && d.line === 6)).toBe(true);
    expect(semanticDiags.some((d) => d.code === 'assign-to-reg' && d.line === 7)).toBe(true);
    expect(semanticDiags.some((d) => d.code === 'nonblocking-in-assign' && d.line === 8)).toBe(true);
    expect(semanticDiags.some((d) => d.code === 'invalid-literal-digit' && d.line === 8)).toBe(true);
    expect(semanticDiags.some((d) => d.code === 'missing-semicolon' && d.line === 9)).toBe(true);

    const rhsHint = lintVerilogSource(`module rhs_typo (
  input  wire clk_in,
  output wire led_out
);
  assign led_out = clk_inn;
endmodule`);
    expect(
      rhsHint.some((d) => d.code === 'undeclared-signal' && d.line === 5 && d.suggestion === 'clk_in')
    ).toBe(true);

    // 4. Unclosed delimiters, begin/end, comment, and string
    const blockErrs = lintVerilogSource(`module blk_err (
  input  wire clk,
  output reg  q
);
  always @(posedeg clk) begin
    q <= (clk & 1'b1;
endmodule`);
    expect(blockErrs.some((d) => d.code === 'keyword-typo' && d.suggestion === 'posedge')).toBe(true);
    expect(blockErrs.some((d) => d.code === 'missing-end')).toBe(true);
    expect(blockErrs.some((d) => d.code === 'unclosed-delimiter')).toBe(true);

    const lexicalErrs = lintVerilogSource(`module lex_err (
  output wire q
);
  parameter S = "unterminated
  /* unclosed comment`);
    expect(lexicalErrs.some((d) => d.code === 'unclosed-string' && d.line === 4)).toBe(true);
    expect(lexicalErrs.some((d) => d.code === 'unclosed-comment' && d.line === 5)).toBe(true);

    // 5. Zero false-positive errors across every non-connector IP catalog block
    for (const block of getAllCatalogBlocks()) {
      if (CONNECTOR_BLOCK_IDS.has(block.id)) continue;
      const errs = lintVerilogSource(block.verilogModule).filter((d) => d.severity === 'error');
      expect(errs, `Unexpected linter error in catalog block ${block.id}`).toEqual([]);
    }

    // 6. Strict statement-level validation catches arbitrary garbage lines everywhere
    const ecppll = getAllCatalogBlocks().find((b) => b.id === 'ecppll')!;
    const ecppllBroken = ecppll.verilogModule.replace(
      'endmodule',
      '  wumbo wumbo he1219849\nendmodule'
    );
    const ecppllErrs = lintVerilogSource(ecppllBroken).filter((d) => d.severity === 'error');
    expect(ecppllErrs.some((d) => d.code === 'syntax-error' && d.line === 61)).toBe(true);

    const outsideErrs = lintVerilogSource(
      `module m(input wire a, output wire b);\n  assign b = a;\nendmodule\nwumbo wumbo`
    );
    expect(outsideErrs.some((d) => d.code === 'syntax-error' && d.line === 4)).toBe(true);

    const procInModErrs = lintVerilogSource(
      `module m(input wire a, output wire b);\n  b = a;\nendmodule`
    );
    expect(procInModErrs.some((d) => d.code === 'procedural-in-module' && d.line === 2)).toBe(true);

    const validSingleLineAlways = lintVerilogSource(
      `module m(input wire a, output reg b);\n  always @(*) b = a;\nendmodule`
    ).filter((d) => d.severity === 'error');
    expect(validSingleLineAlways).toEqual([]);

    const insideAlwaysGarbage = lintVerilogSource(
      `module m(input wire clk, input wire a, output reg b);\n  always @(posedge clk) begin\n    wumbo wumbo he1219849\n    b <= a;\n  end\nendmodule`
    );
    expect(insideAlwaysGarbage.some((d) => d.code === 'syntax-error' && d.line === 3)).toBe(true);

    const validWithAttr = lintVerilogSource(
      `module m(input wire a, output wire b);\n  (* keep = "true" *) wire x;\n  assign x = a;\n  assign b = x;\nendmodule`
    ).filter((d) => d.severity === 'error');
    expect(validWithAttr).toEqual([]);
  });

  it('provides grounded Verilog-2001 autocomplete suggestions and validates /api/ai/verilog-edit inputs', async () => {
    const code = `module demo_cnt #(
  parameter integer WIDTH = 8
) (
  input  wire             clk_in,
  output reg  [WIDTH-1:0] cnt_out
);
  wire tick_en;
  assign tick_en = 1'b1;
  always @(posedge clk_in) begin
    cnt_out <= cnt_out + 1'b1;
  end
endmodule`;

    // Local declared symbols extracted cleanly
    const syms = extractVerilogSymbols(code).map((s) => s.label);
    expect(syms).toContain('WIDTH');
    expect(syms).toContain('clk_in');
    expect(syms).toContain('cnt_out');
    expect(syms).toContain('tick_en');

    // Prefix completion prioritizes local symbol
    const prefixSrc = code.replace('cnt_out +', 'cnt_ +');
    const c1 = getVerilogCompletions(prefixSrc, prefixSrc.indexOf('cnt_') + 4);
    expect(c1.items.some((i) => i.label === 'cnt_out' && i.kind === 'port')).toBe(true);

    // Compiler directive completion
    const dirRes = getVerilogCompletions('`if', 3);
    expect(dirRes.items.some((i) => i.label === '`ifdef')).toBe(true);
    expect(dirRes.items.some((i) => i.label === '`ifndef')).toBe(true);

    // System function completion
    const sysRes = getVerilogCompletions('$cl', 3);
    expect(sysRes.items.some((i) => i.label === '$clog2')).toBe(true);

    // ECP5 primitive pin completion (EHXPLLL)
    const pllSrc = `module p (input wire clki, output wire clkop);\n  EHXPLLL u0 (\n    .CLK\n  );\nendmodule`;
    const pllRes = getVerilogCompletions(pllSrc, pllSrc.indexOf('.CLK') + 4);
    expect(pllRes.items.some((i) => i.label === '.CLKI')).toBe(true);
    expect(pllRes.items.some((i) => i.label === '.CLKOP')).toBe(true);

    // No suggestions inside comments or strings
    const commentSrc = `// cnt_`;
    expect(getVerilogCompletions(commentSrc, commentSrc.length).items).toEqual([]);
    const strSrc = `parameter S = "clk_`;
    expect(getVerilogCompletions(strSrc, strSrc.length).items).toEqual([]);

    // API input validation for /api/ai/verilog-edit
    const db = createDatabase(':memory:');
    const repo = createRepository(db);
    const app = createApp(repo);
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const base = `http://127.0.0.1:${port}`;

      const emptyInstr = await fetch(`${base}/api/ai/verilog-edit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instruction: '   ', code }),
      });
      expect(emptyInstr.status).toBe(400);

      const missingCode = await fetch(`${base}/api/ai/verilog-edit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instruction: 'add reset' }),
      });
      expect(missingCode.status).toBe(400);
    } finally {
      server.close();
      db.sqlite.close();
    }
  });

  it('executes grounded AI agent tools, enforces ECP5-25F limits & pin/port validation, gates flash confirmation, and validates /api/ai/agent', async () => {
    const {
      ECP5_DEVICE_LIMITS,
      computeResourceSummary,
      executeAgentToolCall,
    } = await import('../src/utils/aiAgentExecutor');

    expect(ECP5_DEVICE_LIMITS).toEqual({ luts: 24288, ebrs: 56, plls: 2, dsps: 28 });

    let proj: FpgaProject = structuredClone(INITIAL_PROJECTS[0]);
    proj.boardRevision = 'v8.2';
    proj.nodes = [];
    proj.wires = [];
    proj.pins = [];

    const ctx = {
      getProject: () => proj,
      setProject: (next: FpgaProject) => {
        proj = next;
      },
      customIpBlocks: [],
      bridgeConnected: false,
      hostToolchainAvailable: false,
      allowAutoFlash: false,
      runPipelineStage: async (stage: 'synthesis' | 'pnr' | 'bitstream' | 'flash') => ({
        ok: true,
        stage,
        runner: 'preflight' as const,
        status: 'preflight' as const,
        logTail: ['[PASS] preflight'],
      }),
    };

    // 1. inspect_workspace returns verified Colorlight v8.2 defaults (P6, R7, T6)
    const insp = await executeAgentToolCall({ id: 'c1', name: 'inspect_workspace', arguments: {} }, ctx);
    expect(insp.ok).toBe(true);
    expect(insp.result.boardRevision).toBe('v8.2');
    expect((insp.result.boardDefaults as { oscPin: string; key1Pin: string; led1Pin: string })).toMatchObject({
      oscPin: 'P6',
      key1Pin: 'R7',
      led1Pin: 'T6',
    });

    // 2. list_catalog_blocks returns real catalog blocks
    const listRes = await executeAgentToolCall(
      { id: 'c2', name: 'list_catalog_blocks', arguments: { query: 'prescaler' } },
      ctx
    );
    expect(listRes.ok).toBe(true);
    expect((listRes.result.matchedCount as number)).toBeGreaterThan(0);

    // 3. Reject hallucinated blockId
    const badBlock = await executeAgentToolCall(
      { id: 'c3', name: 'add_block', arguments: { blockId: 'totally_fake_fpga_magic_block' } },
      ctx
    );
    expect(badBlock.ok).toBe(false);
    expect(String(badBlock.result.error)).toContain('does not exist');

    // 4. Add real input (button R7), clock (P6), and output (LED T6)
    const addClk = await executeAgentToolCall(
      { id: 'c4', name: 'add_block', arguments: { blockId: 'ice_input_pin', instanceName: 'clk_25m', parameters: { SIGNAL: 'clk_25m', PIN: 'P6' } } },
      ctx
    );
    expect(addClk.ok).toBe(true);
    expect(addClk.result.assignedPin).toBe('P6');

    const addBtn = await executeAgentToolCall(
      { id: 'c5', name: 'add_block', arguments: { blockId: 'ice_input_pin', instanceName: 'btn_in' } },
      ctx
    );
    expect(addBtn.ok).toBe(true);
    expect(addBtn.result.assignedPin).toBe('R7');

    const addLed = await executeAgentToolCall(
      { id: 'c6', name: 'add_block', arguments: { blockId: 'ice_output_pin', instanceName: 'led_out' } },
      ctx
    );
    expect(addLed.ok).toBe(true);
    expect(addLed.result.assignedPin).toBe('T6');
    expect(proj.nodes).toHaveLength(3);

    // 5. Connect valid output -> input, reject hallucinated port & wrong direction
    const btnNodeId = String(addBtn.result.nodeId);
    const ledNodeId = String(addLed.result.nodeId);
    const btnOutPort = (addBtn.result.ports as Array<{ id: string; direction: string }>).find((p) => p.direction === 'output')!.id;
    const ledInPort = (addLed.result.ports as Array<{ id: string; direction: string }>).find((p) => p.direction === 'input')!.id;

    const badPort = await executeAgentToolCall(
      { id: 'c7', name: 'connect_ports', arguments: { sourceNodeId: btnNodeId, sourcePortId: 'nonexistent_port', targetNodeId: ledNodeId, targetPortId: ledInPort } },
      ctx
    );
    expect(badPort.ok).toBe(false);
    expect(Array.isArray(badPort.result.availablePorts)).toBe(true);

    const badDir = await executeAgentToolCall(
      { id: 'c8', name: 'connect_ports', arguments: { sourceNodeId: ledNodeId, sourcePortId: ledInPort, targetNodeId: btnNodeId, targetPortId: btnOutPort } },
      ctx
    );
    expect(badDir.ok).toBe(false);

    const goodWire = await executeAgentToolCall(
      { id: 'c9', name: 'connect_ports', arguments: { sourceNodeId: btnNodeId, sourcePortId: btnOutPort, targetNodeId: ledNodeId, targetPortId: ledInPort } },
      ctx
    );
    expect(goodWire.ok).toBe(true);

    // 6. assign_pin rejects invalid ball, collision, and 74HC245 INPUT
    const badBall = await executeAgentToolCall(
      { id: 'c10', name: 'assign_pin', arguments: { signalName: 'foo', physicalPin: 'ZZ99', direction: 'OUTPUT' } },
      ctx
    );
    expect(badBall.ok).toBe(false);

    const hub75Input = await executeAgentToolCall(
      { id: 'c11', name: 'assign_pin', arguments: { signalName: 'bad_in', physicalPin: 'C4', direction: 'INPUT' } },
      ctx
    );
    expect(hub75Input.ok).toBe(false);
    expect(String(hub75Input.result.error)).toContain('74HC245');

    const collision = await executeAgentToolCall(
      { id: 'c12', name: 'assign_pin', arguments: { signalName: 'other_sig', physicalPin: 'T6', direction: 'OUTPUT' } },
      ctx
    );
    expect(collision.ok).toBe(false);
    expect(String(collision.result.error)).toContain('already assigned');

    // 7. update_block_parameters rejects broken customVerilog
    const addCode = await executeAgentToolCall(
      { id: 'c13', name: 'add_block', arguments: { blockId: 'ice_prescalern' } },
      ctx
    );
    const badRtl = await executeAgentToolCall(
      { id: 'c14', name: 'update_block_parameters', arguments: { nodeId: addCode.result.nodeId, customVerilog: 'module broken(\n wumbo wumbo he1219849\nendmodule' } },
      ctx
    );
    expect(badRtl.ok).toBe(false);
    expect(Array.isArray(badRtl.result.lintErrors)).toBe(true);

    // 8. Resource summary + auto_layout + verify_design
    const resSum = computeResourceSummary(proj);
    expect(resSum.fitsOnDevice).toBe(true);
    expect(resSum.lutsMax).toBe(24288);

    const layoutRes = await executeAgentToolCall({ id: 'c15', name: 'auto_layout', arguments: {} }, ctx);
    expect(layoutRes.ok).toBe(true);

    const verifyRes = await executeAgentToolCall({ id: 'c16', name: 'verify_design', arguments: {} }, ctx);
    expect(verifyRes.ok).toBe(true);

    // 9. Flash pauses for user confirmation when allowAutoFlash is false
    const flashGate = await executeAgentToolCall(
      { id: 'c17', name: 'run_pipeline_stage', arguments: { stage: 'flash' } },
      ctx
    );
    expect(flashGate.ok).toBe(false);
    expect(flashGate.requiresConfirmation).toBe(true);

    // 9b. remove_block removes node and cleans up linked pin
    const nodeCountBefore = proj.nodes.length;
    const remRes = await executeAgentToolCall(
      { id: 'c17b', name: 'remove_block', arguments: { nodeId: addCode.result.nodeId } },
      ctx
    );
    expect(remRes.ok).toBe(true);
    expect(proj.nodes.length).toBe(nodeCountBefore - 1);

    // 10. Validate POST /api/ai/agent input validation
    const db = createDatabase(':memory:');
    const repo = createRepository(db);
    const app = createApp(repo);
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const base = `http://127.0.0.1:${port}`;

      const emptyRes = await fetch(`${base}/api/ai/agent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(emptyRes.status).toBe(400);

      const longRes = await fetch(`${base}/api/ai/agent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userPrompt: 'a'.repeat(4500) }),
      });
      expect(longRes.status).toBe(400);
    } finally {
      server.close();
      db.sqlite.close();
    }
  });
});
