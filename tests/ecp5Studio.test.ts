import http from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../server';
import { INITIAL_PROJECTS } from '../src/data/sampleProjects';
import { createDatabase } from '../src/db/index';
import { createRepository } from '../src/db/repository';
import { FpgaProject, IpBlockDefinition } from '../src/types/fpga';
import { buildProjectSourceBundle, generateLpfContent, generateTopVerilog } from '../src/utils/codeGenerators';
import { verifyProjectPreflight } from '../src/utils/rtlVerifier';
import { parseToolchainLogs, parseVerilogModule, rewriteVerilogModuleName, sanitizeVerilogIdentifier } from '../src/utils/verilogParser';
import { SAMPLE_ICE_FILES, migrateIceToEcp5WithReport, parseIceFile } from '../src/utils/iceParser';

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

