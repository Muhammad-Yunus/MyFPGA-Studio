import { COLORLIGHT_BOARDS, getDefaultPinsForRevision } from '../data/boards';
import { createIdleBuildReport } from '../data/sampleProjects';
import { BoardRevision, CanvasNode, CanvasWire, FpgaProject, IceProjectJson, PinAssignment } from '../types/fpga';

export interface ParsedIceSummary {
  filename: string;
  fileSizeKb: number;
  version: string;
  sourceBoard: string;
  blockCount: number;
  wireCount: number;
  dependencyCount: number;
  blockTypes: string[];
  hasEcp5Extensions: boolean;
  rawJson: IceProjectJson;
}

export const SAMPLE_ICE_FILES: Record<string, { filename: string; json: IceProjectJson }> = {
  'riscv_soc_v1.2.ice': {
    filename: 'riscv_soc_v1.2.ice',
    json: {
      version: '1.2',
      package: {
        name: 'riscv_soc_v1.2',
        version: '1.2.0',
        description: 'PicoRV32 SoC with EBR RAM, UART, and GPIO imported from Icestudio iCE40-HX8K',
        author: 'FPGAwars / Icestudio',
      },
      design: {
        board: 'iCE40-HX8K',
        graph: {
          blocks: [
            { id: 'b-clk', type: 'basic.input', position: { x: 80, y: 120 }, data: { name: 'clk', pins: [{ name: 'CLK', value: 'J3' }], clock: true } },
            { id: 'b-rst', type: 'basic.input', position: { x: 80, y: 240 }, data: { name: 'rst_n', pins: [{ name: 'KEY1', value: 'R9' }] } },
            { id: 'b-rx', type: 'basic.input', position: { x: 80, y: 340 }, data: { name: 'uart_rx', pins: [{ name: 'RX', value: 'B12' }] } },
            { id: 'b-const', type: 'basic.constant', position: { x: 260, y: 80 }, data: { name: 'BAUD_DIV', value: '434' } },
            {
              id: 'b-soc',
              type: 'basic.code',
              position: { x: 420, y: 180 },
              data: {
                name: 'riscv_soc',
                code: 'module riscv_soc(input clk, input rst_n, input uart_rx, output uart_tx, output [7:0] led_out);\n  assign uart_tx = uart_rx;\n  assign led_out = 8\'hA5;\nendmodule',
                ports: {
                  in: [{ name: 'clk' }, { name: 'rst_n' }, { name: 'uart_rx' }],
                  out: [{ name: 'uart_tx' }, { name: 'led_out', size: 8 }],
                },
              },
            },
            { id: 'b-led', type: 'basic.output', position: { x: 760, y: 160 }, data: { name: 'LED1', pins: [{ name: 'LED1', value: 'B5' }] } },
            { id: 'b-tx', type: 'basic.output', position: { x: 760, y: 280 }, data: { name: 'UART_TX', pins: [{ name: 'TX', value: 'B10' }] } },
            { id: 'b-dep1', type: 'iceGates.and2', position: { x: 420, y: 400 }, data: { name: 'glue_and' } },
            { id: 'b-dep2', type: 'iceMux.mux2', position: { x: 580, y: 400 }, data: { name: 'io_mux' } },
          ],
          wires: [
            { source: { block: 'b-clk', port: 'out' }, target: { block: 'b-soc', port: 'clk' } },
            { source: { block: 'b-rst', port: 'out' }, target: { block: 'b-soc', port: 'rst_n' } },
            { source: { block: 'b-rx', port: 'out' }, target: { block: 'b-soc', port: 'uart_rx' } },
            { source: { block: 'b-soc', port: 'led_out' }, target: { block: 'b-led', port: 'in' } },
            { source: { block: 'b-soc', port: 'uart_tx' }, target: { block: 'b-tx', port: 'in' } },
          ],
        },
      },
      dependencies: {
        iceGates: {
          version: '1.2',
          package: { name: 'iceGates', version: '1.0.0', description: 'Logic Gate Collection' },
          design: { board: 'iCE40-HX8K', graph: { blocks: [], wires: [] } },
        },
        iceMux: {
          version: '1.2',
          package: { name: 'iceMux', version: '1.0.0', description: 'Multiplexer Collection' },
          design: { board: 'iCE40-HX8K', graph: { blocks: [], wires: [] } },
        },
      },
    },
  },
  'ice40_blinky_uart.ice': {
    filename: 'ice40_blinky_uart.ice',
    json: {
      version: '1.2',
      package: {
        name: 'ice40_blinky_uart',
        version: '1.0.0',
        description: 'Classic Icestudio Blinky + UART Echo migrated from Alhambra-II (iCE40HX4K)',
        author: 'Obijuan',
      },
      design: {
        board: 'Alhambra-II',
        graph: {
          blocks: [
            { id: 'c1', type: 'basic.input', position: { x: 80, y: 140 }, data: { name: 'CLK', pins: [{ value: '49' }], clock: true } },
            { id: 'c2', type: 'basic.input', position: { x: 80, y: 260 }, data: { name: 'SW1', pins: [{ value: '34' }] } },
            { id: 'c3', type: 'basic.code', position: { x: 340, y: 180 }, data: { name: 'blinky_core', code: 'always @(posedge clk) cnt <= cnt + 1;' } },
            { id: 'c4', type: 'basic.output', position: { x: 660, y: 180 }, data: { name: 'LED0', pins: [{ value: '45' }] } },
          ],
          wires: [
            { source: { block: 'c1', port: 'out' }, target: { block: 'c3', port: 'clk' } },
            { source: { block: 'c2', port: 'out' }, target: { block: 'c3', port: 'rst' } },
            { source: { block: 'c3', port: 'led' }, target: { block: 'c4', port: 'in' } },
          ],
        },
      },
    },
  },
};

export function parseIceFile(filename: string, rawText: string): ParsedIceSummary {
  const parsed = JSON.parse(rawText) as IceProjectJson;
  if (!parsed || !parsed.design || !parsed.design.graph || !Array.isArray(parsed.design.graph.blocks)) {
    throw new Error('Invalid Icestudio (.ice) schema: missing design.graph.blocks array.');
  }

  const depNames = Object.keys(parsed.dependencies || {});
  const blockTypes = Array.from(
    new Set(
      parsed.design.graph.blocks.map((b) => {
        if (b.type.includes('.')) {
          const [ns] = b.type.split('.');
          return ns === 'basic' ? b.type : ns;
        }
        return b.type;
      })
    )
  ).slice(0, 6);

  return {
    filename,
    fileSizeKb: Math.max(1, Math.round(rawText.length / 1024)),
    version: parsed.version || '1.2',
    sourceBoard: parsed.design.board || 'iCE40-HX8K',
    blockCount: parsed.design.graph.blocks.length,
    wireCount: (parsed.design.graph.wires || []).length,
    dependencyCount: depNames.length,
    blockTypes: blockTypes.length > 0 ? blockTypes : ['basic.code'],
    hasEcp5Extensions: Boolean(parsed.ecp5_extensions),
    rawJson: parsed,
  };
}

export interface IceMigrationOptions {
  targetRevision: BoardRevision;
  clockMode: 'pll_50m' | 'pll_100m' | 'direct_25m';
  autoLpfHub75: boolean;
  groupHierarchy: boolean;
}

export function migrateIceToEcp5Project(summary: ParsedIceSummary, opts: IceMigrationOptions): FpgaProject {
  const json = summary.rawJson;
  const board = COLORLIGHT_BOARDS[opts.targetRevision];
  const baseName = summary.filename.replace(/\.ice$/i, '');

  // If this .ice file was exported from MY FPGA STUDIO, restore exact node/wire topology cleanly
  if (json.ecp5_extensions && json.design.graph.blocks.every((b) => b.type.startsWith('ecp5.'))) {
    const restoredNodes: CanvasNode[] = json.design.graph.blocks.map((b) => {
      const paramObj: Record<string, string | number | boolean> = {};
      for (const p of b.data?.params || []) {
        if (p.value === 'true') paramObj[p.name] = true;
        else if (p.value === 'false') paramObj[p.name] = false;
        else if (p.value !== undefined && !Number.isNaN(Number(p.value)) && p.value !== '') paramObj[p.name] = Number(p.value);
        else if (p.value !== undefined) paramObj[p.name] = p.value;
      }
      return {
        id: b.id,
        blockId: b.type.replace(/^ecp5\./, ''),
        instanceName: b.data?.name || b.id,
        x: b.position?.x || 100,
        y: b.position?.y || 120,
        parameterValues: paramObj,
        customVerilog: b.data?.code,
      };
    });
    const restoredWires: CanvasWire[] = (json.design.graph.wires || []).map((w, idx) => ({
      id: `iw_${idx}`,
      sourceNodeId: w.source.block,
      sourcePortId: w.source.port,
      targetNodeId: w.target.block,
      targetPortId: w.target.port,
    }));

    return {
      id: `ice_${Date.now()}`,
      name: summary.filename,
      filename: summary.filename,
      description: json.package?.description || `Imported from ${summary.filename}`,
      boardRevision: json.ecp5_extensions.boardRevision || opts.targetRevision,
      hub75BufferBypassed: false,
      accentTheme: 'teal',
      iconKey: 'ice_graph',
      importedFromIce: true,
      updatedAt: new Date().toISOString().slice(0, 10),
      nodes: restoredNodes,
      wires: restoredWires,
      pins: json.ecp5_extensions.pins || getDefaultPinsForRevision(opts.targetRevision),
      pllConfig: json.ecp5_extensions.pllConfig || {
        clkinFreqMhz: 25.0,
        clkinPin: board.oscPin,
        feedbackMode: 'CLKOP',
        outputs: [
          { id: 'CLKOP', label: 'CLKOP (Primary Output)', enabled: true, targetFreqMhz: 50.0, phaseDeg: 0 },
          { id: 'CLKOS', label: 'CLKOS (Secondary Output)', enabled: false, targetFreqMhz: 25.0, phaseDeg: 0 },
          { id: 'CLKOS2', label: 'CLKOS2 (Output 2)', enabled: false, targetFreqMhz: 100.0, phaseDeg: 0 },
          { id: 'CLKOS3', label: 'CLKOS3 (Output 3)', enabled: false, targetFreqMhz: 12.5, phaseDeg: 0 },
        ],
      },
      buildReport: createIdleBuildReport(50.0),
    };
  }

  // Otherwise, perform intelligent iCE40 -> Colorlight 5A-75E ECP5 schematic migration
  const targetFreq = opts.clockMode === 'pll_100m' ? 100.0 : opts.clockMode === 'pll_50m' ? 50.0 : 25.0;
  const codeBlock = json.design.graph.blocks.find((b) => b.type === 'basic.code');
  const topLabel = codeBlock?.data?.name || baseName;

  const nodes: CanvasNode[] = [
    {
      id: 'mig-board',
      blockId: 'board_colorlight_5a75e',
      instanceName: 'BOARD_5A75E',
      x: 40,
      y: 120,
      parameterValues: { OSC_FREQ_MHZ: 25 },
    },
    {
      id: 'mig-j19',
      blockId: 'j19_inputs',
      instanceName: 'J19_IN',
      x: 40,
      y: 320,
      parameterValues: { PULL_MODE: 'UP' },
    },
    ...(opts.clockMode !== 'direct_25m'
      ? [
          {
            id: 'mig-pll',
            blockId: 'ecppll',
            instanceName: 'sys_clk_pll',
            x: 400,
            y: 100,
            parameterValues: { CLKI_DIV: 1, CLKFB_DIV: 24, CLKOP_DIV: opts.clockMode === 'pll_100m' ? 6 : 12 },
          },
        ]
      : []),
    {
      id: 'mig-top',
      blockId: 'top_logic_blinky_uart',
      instanceName: topLabel,
      titleOverride: `TOP_LOGIC: ${topLabel}`,
      x: opts.clockMode !== 'direct_25m' ? 760 : 400,
      y: 80,
      parameterValues: { CLK_FREQ_HZ: targetFreq * 1_000_000, BAUD_RATE: 115200 },
      customVerilog: codeBlock?.data?.code,
    },
    {
      id: 'mig-ebr',
      blockId: 'dp16kd_bram_4k',
      instanceName: 'DP16KD_EBR',
      x: opts.clockMode !== 'direct_25m' ? 760 : 400,
      y: 340,
      parameterValues: { ADDR_WIDTH: 10, DATA_WIDTH: 32 },
    },
    {
      id: 'mig-j20',
      blockId: 'j20_outputs',
      instanceName: 'J20_OUT',
      x: opts.clockMode !== 'direct_25m' ? 1140 : 760,
      y: 120,
      parameterValues: { DRIVE_MA: '8' },
    },
  ];

  const wires: CanvasWire[] =
    opts.clockMode !== 'direct_25m'
      ? [
          { id: 'mw1', sourceNodeId: 'mig-board', sourcePortId: 'clk_25m', targetNodeId: 'mig-pll', targetPortId: 'clki' },
          { id: 'mw2', sourceNodeId: 'mig-board', sourcePortId: 'rst_n', targetNodeId: 'mig-pll', targetPortId: 'rst_n' },
          { id: 'mw3', sourceNodeId: 'mig-pll', sourcePortId: 'clkop', targetNodeId: 'mig-top', targetPortId: 'clk_50m' },
          { id: 'mw4', sourceNodeId: 'mig-pll', sourcePortId: 'clkop', targetNodeId: 'mig-ebr', targetPortId: 'clka' },
          { id: 'mw5', sourceNodeId: 'mig-board', sourcePortId: 'rst_n', targetNodeId: 'mig-top', targetPortId: 'rst_n' },
          { id: 'mw6', sourceNodeId: 'mig-j19', sourcePortId: 'uart_rx_pin', targetNodeId: 'mig-top', targetPortId: 'uart_rx' },
          { id: 'mw7', sourceNodeId: 'mig-top', sourcePortId: 'led_status', targetNodeId: 'mig-j20', targetPortId: 'led_in' },
          { id: 'mw8', sourceNodeId: 'mig-top', sourcePortId: 'uart_tx', targetNodeId: 'mig-j20', targetPortId: 'uart_tx_in' },
        ]
      : [
          { id: 'mw1', sourceNodeId: 'mig-board', sourcePortId: 'clk_25m', targetNodeId: 'mig-top', targetPortId: 'clk_50m' },
          { id: 'mw2', sourceNodeId: 'mig-board', sourcePortId: 'clk_25m', targetNodeId: 'mig-ebr', targetPortId: 'clka' },
          { id: 'mw3', sourceNodeId: 'mig-board', sourcePortId: 'rst_n', targetNodeId: 'mig-top', targetPortId: 'rst_n' },
          { id: 'mw4', sourceNodeId: 'mig-j19', sourcePortId: 'uart_rx_pin', targetNodeId: 'mig-top', targetPortId: 'uart_rx' },
          { id: 'mw5', sourceNodeId: 'mig-top', sourcePortId: 'led_status', targetNodeId: 'mig-j20', targetPortId: 'led_in' },
          { id: 'mw6', sourceNodeId: 'mig-top', sourcePortId: 'uart_tx', targetNodeId: 'mig-j20', targetPortId: 'uart_tx_in' },
        ];

  const basePins = getDefaultPinsForRevision(opts.targetRevision);
  const pins: PinAssignment[] = opts.autoLpfHub75 ? basePins : basePins.slice(0, 5);

  return {
    id: `ice_${Date.now()}`,
    name: summary.filename,
    filename: summary.filename,
    description: json.package?.description || `Migrated from ${summary.sourceBoard} (${summary.blockCount} blocks, ${summary.wireCount} wires)`,
    boardRevision: opts.targetRevision,
    hub75BufferBypassed: false,
    accentTheme: 'teal',
    iconKey: 'ice_graph',
    importedFromIce: true,
    updatedAt: new Date().toISOString().slice(0, 10),
    nodes,
    wires,
    pins,
    pllConfig: {
      clkinFreqMhz: 25.0,
      clkinPin: board.oscPin,
      feedbackMode: 'CLKOP',
      outputs: [
        { id: 'CLKOP', label: 'CLKOP (Primary Output)', enabled: true, targetFreqMhz: targetFreq, phaseDeg: 0 },
        { id: 'CLKOS', label: 'CLKOS (Secondary Output)', enabled: false, targetFreqMhz: 25.0, phaseDeg: 0 },
        { id: 'CLKOS2', label: 'CLKOS2 (Output 2)', enabled: false, targetFreqMhz: 100.0, phaseDeg: 0 },
        { id: 'CLKOS3', label: 'CLKOS3 (Output 3)', enabled: false, targetFreqMhz: 12.5, phaseDeg: 0 },
      ],
    },
    buildReport: createIdleBuildReport(targetFreq),
  };
}
