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
import { buildProjectSourceBundle, generateLpfContent, generateTopVerilog } from '../src/utils/codeGenerators';
import { verifyProjectPreflight } from '../src/utils/rtlVerifier';
import {
  parseToolchainLogs,
  parseVerilogModule,
  rewriteVerilogModuleName,
  sanitizeVerilogIdentifier,
  sanitizeVerilogModuleSource,
  sanitizeVerilogZeroWidthLiterals,
} from '../src/utils/verilogParser';
import { SAMPLE_ICE_FILES, migrateIceToEcp5WithReport, parseIceFile } from '../src/utils/iceParser';
import { computeCompactTidyLayout } from '../src/utils/canvasLayout';
import { getExpandedSubPorts, parsePortSliceId } from '../src/utils/portSlice';
import { NodeRect, WireRouterInput, routeSchematicWires } from '../src/utils/wireRouter';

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
    // Exact blocks: 1 implicit clk_25m + 4 DFF + 4 LED + 1 Not + 1 Constant(500) + 1 Corazon_ms = 12 nodes
    expect(proj.nodes).toHaveLength(12);
    expect(proj.nodes.some((n) => n.blockId === 'dp16kd_bram_4k')).toBe(false);
    expect(proj.nodes.some((n) => n.blockId === 'j19_inputs')).toBe(false);
    expect(proj.nodes.some((n) => n.blockId === 'ecppll')).toBe(false);

    // Tunnels `loop` and `tic` resolved into direct electrical nets
    expect(report.resolvedTunnels.sort()).toEqual(['loop', 'tic']);
    // 4 DFFs + 1 Heartbeat have implicit global clock wired to clk_25m [P6]
    expect(report.implicitClockTargets).toBe(5);
    expect(report.preservedPins).toContain('led→T6');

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

  it('produces compact consecutive columns without wide cycle-induced gaps in Tidy Layout', () => {
    for (const proj of INITIAL_PROJECTS) {
      const arranged = computeCompactTidyLayout(proj.nodes, proj.wires, () => 180, 296);
      const uniqueXs = Array.from(new Set(arranged.map((n) => n.x))).sort((a, b) => a - b);
      // Consecutive 380px columns starting at x=40: no skipped/empty columns!
      uniqueXs.forEach((xVal, idx) => {
        expect(xVal).toBe(40 + idx * 380);
      });
    }
    // Specifically verify blinky_uart_hub75 (which has TOP_LOGIC <-> EBR cycle) stays <= 4 columns
    const blinkyArranged = computeCompactTidyLayout(
      INITIAL_PROJECTS[0].nodes,
      INITIAL_PROJECTS[0].wires,
      () => 180,
      296
    );
    const maxColX = Math.max(...blinkyArranged.map((n) => n.x));
    expect(maxColX).toBeLessThanOrEqual(40 + 3 * 380);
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

    return routed;
  }

  function buildRouterInputsFromProject(proj: FpgaProject): { rects: NodeRect[]; wires: WireRouterInput[] } {
    const NODE_WIDTH = 296;
    const PORT_STUB = 10;
    const nodesById = new Map(proj.nodes.map((n) => [n.id, n]));
    const rects: NodeRect[] = proj.nodes.map((n) => ({
      id: n.id,
      x1: Math.round(n.x),
      y1: Math.round(n.y),
      x2: Math.round(n.x + NODE_WIDTH),
      y2: Math.round(n.y + 180),
    }));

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
        p1: { x: sn.x + NODE_WIDTH + PORT_STUB, y: sn.y + 68 + si * 22, direction: 'output' },
        p2: { x: tn.x - PORT_STUB, y: tn.y + 68 + ti * 22, direction: 'input' },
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
    proj.nodes = computeCompactTidyLayout(proj.nodes, proj.wires, () => 180, 296);

    // Must fold overly wide 7-rank ring into at most 4 consecutive columns across >= 2 vertical bands
    const uniqueXs = Array.from(new Set(proj.nodes.map((n) => n.x))).sort((a, b) => a - b);
    const uniqueYs = Array.from(new Set(proj.nodes.map((n) => n.y))).sort((a, b) => a - b);
    expect(uniqueXs.length).toBeLessThanOrEqual(4);
    expect(uniqueYs.length).toBeGreaterThanOrEqual(2);
    uniqueXs.forEach((xVal, idx) => expect(xVal).toBe(40 + idx * 380));

    // Must preserve logical ring order (NOT break at dff-0 -> dff-1!)
    const posOf = (id: string) => proj.nodes.find((n) => n.id === id)!;
    const d0 = posOf('dff-0');
    const d1 = posOf('dff-1');
    const d2 = posOf('dff-2');
    const d3 = posOf('dff-3');
    const uNot = posOf('not-0');
    expect(d0.y).toBeLessThan(d2.y); // Band 0 before Band 1
    expect(d0.x).toBeLessThan(d1.x); // dff-0 left of dff-1
    expect(d2.x).toBeLessThan(d3.x); // dff-2 left of dff-3
    expect(d3.x).toBeLessThan(uNot.x); // dff-3 left of not-0

    const { rects, wires } = buildRouterInputsFromProject(proj);
    const routedOn = assertValidRouting('ring_dffs [ON]', wires, rects, true);
    assertValidRouting('ring_dffs [OFF]', wires, rects, false);
    // Global clk_25m & tic fanouts should produce crisp T-junction branch dots
    expect(routedOn.junctions.length).toBeGreaterThanOrEqual(2);
  });

  it('allocates distinct well-spaced vertical tracks in a dense 6-net adjacent-column corridor', () => {
    // Mirrors the close-up TOP_LOGIC -> dp16kd_bram_4k corridor (colStep=380, NODE_WIDTH=296, stub=10 => 64px tip gap)
    const rects: NodeRect[] = [
      { id: 'left', x1: 40, y1: 100, x2: 336, y2: 310 },
      { id: 'right', x1: 420, y1: 160, x2: 716, y2: 370 },
    ];
    const wires: WireRouterInput[] = [
      { id: 'w1', netKey: 'left:wea', sourceNodeId: 'left', sourcePortId: 'wea', targetNodeId: 'right', targetPortId: 'wea', p1: { x: 346, y: 150, direction: 'output' }, p2: { x: 410, y: 210, direction: 'input' }, isBus: false },
      { id: 'w2', netKey: 'left:addr', sourceNodeId: 'left', sourcePortId: 'addr', targetNodeId: 'right', targetPortId: 'addr', p1: { x: 346, y: 174, direction: 'output' }, p2: { x: 410, y: 234, direction: 'input' }, isBus: true },
      { id: 'w3', netKey: 'left:wdata', sourceNodeId: 'left', sourcePortId: 'wdata', targetNodeId: 'right', targetPortId: 'dina', p1: { x: 346, y: 198, direction: 'output' }, p2: { x: 410, y: 258, direction: 'input' }, isBus: true },
      { id: 'w4', netKey: 'left:rgb', sourceNodeId: 'left', sourcePortId: 'rgb', targetNodeId: 'right', targetPortId: 'rgb', p1: { x: 346, y: 222, direction: 'output' }, p2: { x: 410, y: 282, direction: 'input' }, isBus: true },
      { id: 'w5', netKey: 'left:sync', sourceNodeId: 'left', sourcePortId: 'sync', targetNodeId: 'right', targetPortId: 'sync', p1: { x: 346, y: 246, direction: 'output' }, p2: { x: 410, y: 306, direction: 'input' }, isBus: true },
      { id: 'w6', netKey: 'left:clk', sourceNodeId: 'left', sourcePortId: 'clk', targetNodeId: 'right', targetPortId: 'clka', p1: { x: 346, y: 270, direction: 'output' }, p2: { x: 410, y: 190, direction: 'input' }, isBus: false },
    ];

    const routed = assertValidRouting('dense_corridor [ON]', wires, rects, true);
    assertValidRouting('dense_corridor [OFF]', wires, rects, false);

    // Every single net must have a unique vertical X coordinate separated by >= 5px
    const vXs = routed.wires.map((rw) => {
      const vSeg = rw.pts.find((p, i) => i < rw.pts.length - 1 && p[0] === rw.pts[i + 1][0]);
      return vSeg ? vSeg[0] : -1;
    });
    const sortedXs = [...vXs].sort((a, b) => a - b);
    expect(new Set(sortedXs).size).toBe(6);
    for (let i = 0; i < sortedXs.length - 1; i++) {
      expect(sortedXs[i + 1] - sortedXs[i]).toBeGreaterThanOrEqual(5);
    }
  });
});



