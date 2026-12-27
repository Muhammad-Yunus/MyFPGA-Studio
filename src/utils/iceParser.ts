import { COLORLIGHT_BOARDS, getDefaultPinsForRevision } from '../data/boards';
import { createIdleBuildReport } from '../data/sampleProjects';
import {
  BlockColorTheme,
  BoardRevision,
  CanvasNode,
  CanvasWire,
  FpgaProject,
  IceBlock,
  IceProjectJson,
  IpParameter,
  IpPort,
  PinAssignment,
} from '../types/fpga';
import {
  parseVerilogModule,
  rewriteVerilogModuleName,
  sanitizeVerilogIdentifier,
  sanitizeVerilogModuleSource,
  sanitizeVerilogZeroWidthLiterals,
  translateIce40PrimitivesForEcp5,
} from './verilogParser';
import {
  SCHEMATIC_COL_STEP,
  SCHEMATIC_GRID_SIZE,
  SCHEMATIC_NODE_WIDTH,
  SCHEMATIC_PORT_STUB_LEN,
  computeMinCorridorGap,
  getSchematicNodeHeight,
  snapToSchematicGrid,
} from './wireRouter';

export interface ParsedIcePinInfo {
  id: string;
  label: string;
  direction: 'input' | 'output';
  width: number;
  rawPins: string[];
  isClock: boolean;
  isVirtual: boolean;
}

export interface ParsedIceSummary {
  filename: string;
  fileSizeKb: number;
  version: string;
  sourceBoard: string;
  blockCount: number;
  wireCount: number;
  dependencyCount: number;
  dependencyNames: string[];
  blockTypes: string[];
  infoNotes: string[];
  labelTunnels: string[];
  pinSummary: ParsedIcePinInfo[];
  codeBlockCount: number;
  constantCount: number;
  hasEcp5Extensions: boolean;
  rawJson: IceProjectJson;
}

export interface IceMigrationOptions {
  targetRevision: BoardRevision;
  clockMode: 'direct_25m' | 'pll_50m' | 'pll_100m';
  autoLpfHub75: boolean;
  groupHierarchy: boolean;
}

export interface IceMigrationReport {
  project: FpgaProject;
  importedNodeCount: number;
  resolvedTunnels: string[];
  implicitClockTargets: number;
  pllInjected: boolean;
  preservedPins: string[];
  remappedPins: Array<{ signal: string; fromPin: string; toPin: string; reason: string }>;
  warnings: string[];
}

export const SAMPLE_ICE_FILES: Record<string, { filename: string; json: IceProjectJson }> = {
  '03. Ring of four DFFs.ice': {
    filename: '03. Ring of four DFFs.ice',
    json: {
      version: '1.2',
      package: {
        name: '03. Ring of four DFFs',
        version: '1.0.0',
        description: 'A ring of four D flip-flops. The sequence is shown in the LEDs',
        author: 'FPGAwars / Icestudio',
      },
      design: {
        board: 'ColorLight-5A-75E-V6',
        graph: {
          blocks: [
            {
              id: 'info-1',
              type: 'basic.info',
              position: { x: 80, y: 40 },
              data: { info: 'A ring of four D flip-flops\nThe sequence is shown in the LEDs', readonly: true },
            },
            { id: 'lbl-loop-in', type: 'basic.inputLabel', position: { x: 80, y: 200 }, data: { name: 'loop', blockColor: 'fuchsia' } },
            { id: 'lbl-tic-0', type: 'basic.inputLabel', position: { x: 100, y: 290 }, data: { name: 'tic', blockColor: 'darkblue' } },
            { id: 'dff-0', type: 'dep_dff_load', position: { x: 200, y: 180 }, data: {} },
            { id: 'led-0', type: 'basic.output', position: { x: 300, y: 80 }, data: { name: 'LED', pins: [{ index: '0', name: 'LED1', value: 'T6' }] } },

            { id: 'lbl-tic-1', type: 'basic.inputLabel', position: { x: 260, y: 290 }, data: { name: 'tic', blockColor: 'darkblue' } },
            { id: 'dff-1', type: 'dep_dff_load', position: { x: 360, y: 180 }, data: {} },
            { id: 'led-1', type: 'basic.output', position: { x: 460, y: 80 }, data: { name: 'LED', pins: [{ index: '0', name: '', value: '' }] } },

            { id: 'lbl-tic-2', type: 'basic.inputLabel', position: { x: 420, y: 290 }, data: { name: 'tic', blockColor: 'darkblue' } },
            { id: 'dff-2', type: 'dep_dff_load', position: { x: 520, y: 180 }, data: {} },
            { id: 'led-2', type: 'basic.output', position: { x: 620, y: 80 }, data: { name: 'LED', pins: [{ index: '0', name: '', value: '' }] } },

            { id: 'lbl-tic-3', type: 'basic.inputLabel', position: { x: 580, y: 290 }, data: { name: 'tic', blockColor: 'darkblue' } },
            { id: 'dff-3', type: 'dep_dff_load', position: { x: 680, y: 180 }, data: {} },
            { id: 'led-3', type: 'basic.output', position: { x: 780, y: 80 }, data: { name: 'LED', pins: [{ index: '0', name: '', value: '' }] } },

            { id: 'not-0', type: 'dep_not_gate', position: { x: 840, y: 190 }, data: {} },
            { id: 'lbl-loop-out', type: 'basic.outputLabel', position: { x: 980, y: 200 }, data: { name: 'loop', blockColor: 'fuchsia' } },

            { id: 'const-500', type: 'basic.constant', position: { x: 180, y: 380 }, data: { name: '', value: '500', local: false } },
            { id: 'hb-0', type: 'dep_heartbeat_ms', position: { x: 180, y: 490 }, data: {} },
            { id: 'lbl-tic-out', type: 'basic.outputLabel', position: { x: 320, y: 500 }, data: { name: 'tic', blockColor: 'darkblue' } },
          ],
          wires: [
            { source: { block: 'lbl-loop-in', port: 'out' }, target: { block: 'dff-0', port: 'd' } },
            { source: { block: 'lbl-tic-0', port: 'out' }, target: { block: 'dff-0', port: 'load' } },
            { source: { block: 'dff-0', port: 'q' }, target: { block: 'led-0', port: 'in' } },
            { source: { block: 'dff-0', port: 'q' }, target: { block: 'dff-1', port: 'd' } },

            { source: { block: 'lbl-tic-1', port: 'out' }, target: { block: 'dff-1', port: 'load' } },
            { source: { block: 'dff-1', port: 'q' }, target: { block: 'led-1', port: 'in' } },
            { source: { block: 'dff-1', port: 'q' }, target: { block: 'dff-2', port: 'd' } },

            { source: { block: 'lbl-tic-2', port: 'out' }, target: { block: 'dff-2', port: 'load' } },
            { source: { block: 'dff-2', port: 'q' }, target: { block: 'led-2', port: 'in' } },
            { source: { block: 'dff-2', port: 'q' }, target: { block: 'dff-3', port: 'd' } },

            { source: { block: 'lbl-tic-3', port: 'out' }, target: { block: 'dff-3', port: 'load' } },
            { source: { block: 'dff-3', port: 'q' }, target: { block: 'led-3', port: 'in' } },
            { source: { block: 'dff-3', port: 'q' }, target: { block: 'not-0', port: 'in' } },

            { source: { block: 'not-0', port: 'out' }, target: { block: 'lbl-loop-out', port: 'in' } },
            { source: { block: 'const-500', port: 'constant-out' }, target: { block: 'hb-0', port: 'ms' } },
            { source: { block: 'hb-0', port: 'out' }, target: { block: 'lbl-tic-out', port: 'in' } },
          ],
        },
      },
      dependencies: {
        dep_dff_load: {
          version: '1.2',
          package: { name: 'Biestable D (load)', version: '1.0.0', description: 'D flip-flop with synchronous load enable' },
          design: {
            board: 'ColorLight-5A-75E-V6',
            graph: {
              blocks: [
                { id: 'clk', type: 'basic.input', position: { x: 40, y: 40 }, data: { name: 'clk', clock: true } },
                { id: 'd', type: 'basic.input', position: { x: 40, y: 120 }, data: { name: 'd' } },
                { id: 'load', type: 'basic.input', position: { x: 40, y: 200 }, data: { name: 'load' } },
                { id: 'q', type: 'basic.output', position: { x: 420, y: 120 }, data: { name: 'q' } },
                {
                  id: 'code',
                  type: 'basic.code',
                  position: { x: 200, y: 100 },
                  data: {
                    code: 'reg q_reg = 1\'b0;\nalways @(posedge clk)\n  if (load)\n    q_reg <= d;\nassign q = q_reg;',
                    ports: { in: [{ name: 'clk' }, { name: 'd' }, { name: 'load' }], out: [{ name: 'q' }] },
                  },
                },
              ],
              wires: [
                { source: { block: 'clk', port: 'out' }, target: { block: 'code', port: 'clk' } },
                { source: { block: 'd', port: 'out' }, target: { block: 'code', port: 'd' } },
                { source: { block: 'load', port: 'out' }, target: { block: 'code', port: 'load' } },
                { source: { block: 'code', port: 'q' }, target: { block: 'q', port: 'in' } },
              ],
            },
          },
        },
        dep_not_gate: {
          version: '1.2',
          package: { name: 'Not', version: '1.0.0', description: 'Single-bit inverter gate' },
          design: {
            board: 'ColorLight-5A-75E-V6',
            graph: {
              blocks: [
                { id: 'in', type: 'basic.input', position: { x: 40, y: 80 }, data: { name: 'in' } },
                { id: 'out', type: 'basic.output', position: { x: 360, y: 80 }, data: { name: 'out' } },
                {
                  id: 'code',
                  type: 'basic.code',
                  position: { x: 180, y: 60 },
                  data: {
                    code: 'assign out = ~in;',
                    ports: { in: [{ name: 'in' }], out: [{ name: 'out' }] },
                  },
                },
              ],
              wires: [
                { source: { block: 'in', port: 'out' }, target: { block: 'code', port: 'in' } },
                { source: { block: 'code', port: 'out' }, target: { block: 'out', port: 'in' } },
              ],
            },
          },
        },
        dep_heartbeat_ms: {
          version: '1.2',
          package: { name: 'Corazon_ms', version: '1.0.0', description: 'Periodic tic pulse generator in milliseconds' },
          design: {
            board: 'ColorLight-5A-75E-V6',
            graph: {
              blocks: [
                { id: 'clk', type: 'basic.input', position: { x: 40, y: 40 }, data: { name: 'clk', clock: true } },
                { id: 'ms', type: 'basic.constant', position: { x: 180, y: 20 }, data: { name: 'ms', value: '500', local: false } },
                { id: 'out', type: 'basic.output', position: { x: 420, y: 120 }, data: { name: 'out' } },
                {
                  id: 'code',
                  type: 'basic.code',
                  position: { x: 200, y: 100 },
                  data: {
                    code: 'localparam integer CYCLES = ms * 25000;\nreg [31:0] cnt = 32\'d0;\nreg tic_r = 1\'b0;\nalways @(posedge clk) begin\n  if (cnt >= CYCLES - 1) begin\n    cnt <= 32\'d0;\n    tic_r <= 1\'b1;\n  end else begin\n    cnt <= cnt + 1\'b1;\n    tic_r <= 1\'b0;\n  end\nend\nassign out = tic_r;',
                    params: [{ name: 'ms' }],
                    ports: { in: [{ name: 'clk' }], out: [{ name: 'out' }] },
                  },
                },
              ],
              wires: [
                { source: { block: 'clk', port: 'out' }, target: { block: 'code', port: 'clk' } },
                { source: { block: 'ms', port: 'constant-out' }, target: { block: 'code', port: 'ms' } },
                { source: { block: 'code', port: 'out' }, target: { block: 'out', port: 'in' } },
              ],
            },
          },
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
        description: 'Classic Icestudio Blinky + Reset imported from Alhambra-II (iCE40HX4K)',
        author: 'Obijuan',
      },
      design: {
        board: 'Alhambra-II',
        graph: {
          blocks: [
            { id: 'c1', type: 'basic.input', position: { x: 80, y: 120 }, data: { name: 'CLK', pins: [{ value: '49' }], clock: true } },
            { id: 'c2', type: 'basic.input', position: { x: 80, y: 240 }, data: { name: 'SW1', pins: [{ value: '34' }] } },
            {
              id: 'c3',
              type: 'basic.code',
              position: { x: 340, y: 160 },
              data: {
                name: 'blinky_core',
                code: 'reg [23:0] cnt = 24\'d0;\nalways @(posedge clk) begin\n  if (!rst) cnt <= 24\'d0;\n  else cnt <= cnt + 1\'b1;\nend\nassign led = cnt[23];',
                ports: { in: [{ name: 'clk' }, { name: 'rst' }], out: [{ name: 'led' }] },
              },
            },
            { id: 'c4', type: 'basic.output', position: { x: 660, y: 160 }, data: { name: 'LED0', pins: [{ value: '45' }] } },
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

  const depNames = Object.keys(parsed.dependencies || {}).map(
    (k) => parsed.dependencies?.[k]?.package?.name || k
  );

  const blocks = parsed.design.graph.blocks;
  const infoNotes: string[] = [];
  const tunnelSet = new Set<string>();
  const pinSummary: ParsedIcePinInfo[] = [];
  let codeBlockCount = 0;
  let constantCount = 0;

  for (const b of blocks) {
    if (b.type === 'basic.info' && b.data?.info) {
      infoNotes.push(String(b.data.info).trim());
    } else if (b.type === 'basic.inputLabel' || b.type === 'basic.outputLabel') {
      if (b.data?.name) tunnelSet.add(b.data.name.trim());
    } else if (b.type === 'basic.input' || b.type === 'basic.output') {
      const rawPins = (b.data?.pins || []).map((p) => String(p.value || '').trim());
      pinSummary.push({
        id: b.id,
        label: b.data?.name || (b.type === 'basic.input' ? 'IN' : 'OUT'),
        direction: b.type === 'basic.input' ? 'input' : 'output',
        width: Math.max(1, rawPins.length),
        rawPins,
        isClock: Boolean(b.data?.clock),
        isVirtual: Boolean(b.data?.virtual),
      });
    } else if (b.type === 'basic.code') {
      codeBlockCount++;
    } else if (b.type === 'basic.constant' || b.type === 'basic.memory') {
      constantCount++;
    }
  }

  const blockTypes = Array.from(
    new Set(
      blocks.map((b) => {
        if (parsed.dependencies && parsed.dependencies[b.type]) {
          return parsed.dependencies[b.type].package?.name || b.type;
        }
        return b.type;
      })
    )
  ).slice(0, 8);

  return {
    filename,
    fileSizeKb: Math.max(1, Math.round(rawText.length / 1024)),
    version: parsed.version || '1.2',
    sourceBoard: parsed.design.board || 'Unknown',
    blockCount: blocks.length,
    wireCount: (parsed.design.graph.wires || []).length,
    dependencyCount: depNames.length,
    dependencyNames: depNames,
    blockTypes: blockTypes.length > 0 ? blockTypes : ['basic.code'],
    infoNotes,
    labelTunnels: Array.from(tunnelSet),
    pinSummary,
    codeBlockCount,
    constantCount,
    hasEcp5Extensions: Boolean(parsed.ecp5_extensions),
    rawJson: parsed,
  };
}

function parseIcePortWidth(entry: { name?: string; size?: number; range?: string }): number {
  if (typeof entry.size === 'number' && entry.size > 0) return entry.size;
  if (entry.range) {
    const m = entry.range.match(/\[(\d+)\s*:\s*(\d+)\]/);
    if (m) return Math.max(1, Math.abs(Number(m[1]) - Number(m[2])) + 1);
  }
  return 1;
}

function getIceBlockPortWidth(data: IceBlock['data']): number {
  if (data) {
    const explicit = parseIcePortWidth(data);
    if (explicit > 1) return explicit;
    if (Array.isArray(data.pins) && data.pins.length > 0) {
      return Math.max(1, data.pins.length);
    }
  }
  return 1;
}

function parseIceParamValue(raw: unknown): { type: 'number' | 'string'; value: number | string; verilogLiteral: string } {
  const valStr = String(raw ?? '0').trim() || '0';
  const stripped = valStr.replace(/_/g, '');
  if (/^-?\d+$/.test(stripped)) {
    const n = Number(stripped);
    return { type: 'number', value: n, verilogLiteral: String(n) };
  }
  return { type: 'string', value: valStr, verilogLiteral: valStr };
}

function inferIcePortType(name: string, width: number, forceClock = false): IpPort['type'] {
  if (forceClock) return 'clock';
  const low = name.toLowerCase();
  if (low === 'clk' || low === 'clock' || low.startsWith('clk_') || low.endsWith('_clk')) return 'clock';
  if (low === 'rst' || low === 'rst_n' || low === 'reset') return 'reset';
  return width > 1 ? 'bus' : 'bit';
}

/**
 * Maps an Icestudio dependency/block title to a real HardwareSymbol key and theme
 * consistent with src/data/icestudioBlocks.ts and src/components/HardwareSymbol.tsx.
 */
function classifyIceBlockVisual(
  title: string,
  rawType = ''
): { colorTheme: BlockColorTheme; symbolKey: string } {
  const text = `${title} ${rawType}`.toLowerCase();

  // Timers / Heartbeats / Clock Dividers / Prescalers / Delays
  if (/corazon|heart|pwm|prescal|clk[-_ ]?div|clock[-_ ]?div|tic[-_ ]?ms|delay/.test(text)) {
    return { colorTheme: 'gold', symbolKey: 'pwm_waves' };
  }
  if (/pll|ehxplll/.test(text)) {
    return { colorTheme: 'gold', symbolKey: 'sine_pll' };
  }
  if (/timer|watchdog/.test(text)) {
    return { colorTheme: 'gold', symbolKey: 'timer_regs' };
  }

  // Counters
  if (/counter|contador|prescaler/.test(text)) {
    return { colorTheme: 'gold', symbolKey: 'counter_block' };
  }

  // Flip-flops & Latches
  if (/\bdff\b|\btff\b|\bjkff\b|\bsrff\b|\brs[-_ ]?ff\b|flip[-_ ]?flop|biestable|latch/.test(text)) {
    return { colorTheme: 'orange', symbolKey: 'ff_block' };
  }

  // Registers / Shift registers
  if (/\breg\b|register|shift[-_ ]?reg/.test(text)) {
    return { colorTheme: 'orange', symbolKey: 'timer_regs' };
  }

  // Logic Gates (order specific before generic: XOR/XNOR before OR, NAND before AND)
  if (/\bxn?or\d*\b/.test(text)) {
    return { colorTheme: 'orange', symbolKey: 'gate_xor' };
  }
  if (/\b(not|inv|inverter)\d*\b/.test(text)) {
    return { colorTheme: 'orange', symbolKey: 'gate_not' };
  }
  if (/\bn?or\d*\b/.test(text)) {
    return { colorTheme: 'orange', symbolKey: 'gate_or' };
  }
  if (/\bn?and\d*\b/.test(text)) {
    return { colorTheme: 'orange', symbolKey: 'gate_and' };
  }

  // Mux / Demux / Switcher
  if (/\bde?mux\b|\bmux\d*\b/.test(text)) {
    return { colorTheme: 'orange', symbolKey: 'mux_2_1' };
  }

  // Reset / Debouncer
  if (/debounce|reset|rst[-_ ]?sync/.test(text)) {
    return { colorTheme: 'orange', symbolKey: 'reset_sync' };
  }

  // Constants
  if (/\b(bit[-_ ]?[01]|const|constant|gen[-_ ]?constant)\b/.test(text)) {
    return { colorTheme: 'gold', symbolKey: 'bit_const' };
  }

  // Memory / Storage
  if (/\bfifo\b/.test(text)) {
    return { colorTheme: 'gold', symbolKey: 'fifo_queue' };
  }
  if (/\b(rom|lut|table)\b/.test(text)) {
    return { colorTheme: 'gold', symbolKey: 'rom_table' };
  }
  if (/\b(ram|bram|ebr|dp16kd|mem)\b/.test(text)) {
    return { colorTheme: 'gold', symbolKey: 'bram_cylinder' };
  }

  // Arithmetic / DSP
  if (/adder|add|sub|mult|mac|alu|dsp|cordic|fir|dds|geu|comp/.test(text)) {
    return { colorTheme: 'gold', symbolKey: 'dsp_mult' };
  }

  // Serial & Protocols
  if (/uart|serial|\btx\b|\brx\b/.test(text)) {
    return { colorTheme: 'teal', symbolKey: 'uart_arrows' };
  }
  if (/\bspi\b/.test(text)) {
    return { colorTheme: 'brown', symbolKey: 'spi_lines' };
  }
  if (/\bi2c\b|twi/.test(text)) {
    return { colorTheme: 'brown', symbolKey: 'i2c_tristate' };
  }
  if (/wishbone|axi|crossbar|bus[-_ ]?bridge/.test(text)) {
    return { colorTheme: 'brown', symbolKey: 'crossbar_matrix' };
  }

  // Display / Output peripherals
  if (/7[-_ ]?seg|seven[-_ ]?seg|disp/.test(text)) {
    return { colorTheme: 'teal', symbolKey: 'seven_seg' };
  }
  if (/\bled\b|neopixel|ws2812/.test(text)) {
    return { colorTheme: 'teal', symbolKey: 'serial_led' };
  }
  if (/tristate|buffer/.test(text)) {
    return { colorTheme: 'teal', symbolKey: 'buffer_triangle' };
  }

  return { colorTheme: 'orange', symbolKey: 'chip_logic' };
}

function wrapIceCodeAsVerilogModule(
  modName: string,
  rawBody: string,
  inPorts: Array<{ id: string; width: number; isClock?: boolean }>,
  outPorts: Array<{ id: string; width: number }>,
  paramNames: Array<{ name: string; defaultVal: string }>
): string {
  const cleanName = sanitizeVerilogIdentifier(modName, 'ice_mod');
  const rawSanitized = sanitizeVerilogZeroWidthLiterals((rawBody || '').trim());
  const trimmed = translateIce40PrimitivesForEcp5(rawSanitized).code;

  // If the author already wrote a complete module ... endmodule in basic.code, rewrite its name cleanly
  if (/^\s*module\s+[a-zA-Z_]/m.test(trimmed) && /\bendmodule\b/.test(trimmed)) {
    return sanitizeVerilogModuleSource(rewriteVerilogModuleName(trimmed, cleanName), 'ice_mod');
  }

  const allPorts = [
    ...inPorts.map((p) => ({ ...p, dir: 'input' as const })),
    ...outPorts.map((p) => ({ ...p, dir: 'output' as const })),
  ];

  const paramHeader =
    paramNames.length > 0
      ? ` #(\n${paramNames
          .map((p) => `  parameter integer ${sanitizeVerilogIdentifier(p.name, 'P')} = ${p.defaultVal || '0'}`)
          .join(',\n')}\n)`
      : '';

  // Check if body already explicitly declares `reg <outPort>` or `wire <outPort>`
  const bodyHasExplicitPortVar = allPorts.some((p) =>
    new RegExp(`\\b(reg|wire|logic)\\b[^;]*\\b${p.id}\\b`).test(trimmed)
  );

  if (bodyHasExplicitPortVar) {
    // Non-ANSI port list makes internal `reg q = 0;` declarations 100% legal in Verilog-2001 / Yosys
    const portList = allPorts.map((p) => `  ${p.id}`).join(',\n');
    const dirDecls = allPorts
      .map((p) => {
        const range = p.width > 1 ? `[${p.width - 1}:0] ` : '';
        return `  ${p.dir === 'input' ? 'input  wire' : 'output     '} ${range}${p.id};`;
      })
      .join('\n');

    return `module ${cleanName}${paramHeader} (\n${portList}\n);\n${dirDecls}\n\n${trimmed || '  // Empty basic.code block'}\nendmodule`;
  }

  // ANSI Verilog-2001 declaration: detect procedural outputs (`always`/`initial` assigning to `out`) -> `output reg`
  const portDecls = allPorts.map((p) => {
    const range = p.width > 1 ? `[${p.width - 1}:0] ` : '';
    if (p.dir === 'input') {
      return `  input  wire ${range}${p.id}`;
    }
    const isProcedural =
      new RegExp(`\\b${p.id}\\s*(?:\\[[^\\]]+\\]\\s*)?<=`).test(trimmed) ||
      (/\balways\b|\binitial\b/.test(trimmed) && new RegExp(`\\b${p.id}\\s*=`).test(trimmed) && !new RegExp(`\\bassign\\s+${p.id}\\b`).test(trimmed));
    return `  ${isProcedural ? 'output reg ' : 'output wire'} ${range}${p.id}`;
  });

  const fallbackBody =
    trimmed ||
    (outPorts.length > 0 ? outPorts.map((p) => `  assign ${p.id} = ${p.width}'d0;`).join('\n') : '  // No logic');

  return `module ${cleanName}${paramHeader} (\n${portDecls.join(',\n')}\n);\n${fallbackBody}\nendmodule`;
}

interface CompiledIceModule {
  moduleName: string;
  ownVerilog: string;
  verilogCode: string;
  ports: IpPort[];
  parameters: IpParameter[];
  portAliasMap: Record<string, string>; // maps Icestudio port id / name / block UUID -> Verilog port/param id
  helperModuleMap: Array<{ moduleName: string; verilog: string }>; // deduplicated nested sub-modules
  helperModules: string[]; // nested sub-modules needed by this module
  isTimerOrClock: boolean;
}

function isSimpleDependency(graphBlocks: IceBlock[]): boolean {
  const logicBlocks = graphBlocks.filter(
    (b) =>
      b.type !== 'basic.input' &&
      b.type !== 'basic.output' &&
      b.type !== 'basic.constant' &&
      b.type !== 'basic.memory' &&
      b.type !== 'basic.inputLabel' &&
      b.type !== 'basic.outputLabel' &&
      b.type !== 'basic.info'
  );
  return logicBlocks.length === 1 && logicBlocks[0].type === 'basic.code';
}

function compileDependencyToVerilog(
  depKey: string,
  depJson: IceProjectJson,
  rootDeps: Record<string, IceProjectJson>,
  usedModuleNames: Set<string>,
  depth = 0,
  compiledCache = new Map<string, CompiledIceModule>()
): CompiledIceModule {
  const cached = compiledCache.get(depKey);
  if (cached) {
    return cached;
  }

  const rawTitle = depJson.package?.name || depKey;
  let baseName = sanitizeVerilogIdentifier(rawTitle.toLowerCase(), 'ice_dep');
  while (usedModuleNames.has(baseName)) {
    baseName = `${baseName}_v`;
  }
  usedModuleNames.add(baseName);

  const blocks = depJson.design?.graph?.blocks || [];
  const wires = depJson.design?.graph?.wires || [];
  const resolvedDepWires = resolveIceLabelTunnels(blocks, wires);
  const portAliasMap: Record<string, string> = {};
  const ports: IpPort[] = [];
  const parameters: IpParameter[] = [];

  // Map top-level I/O blocks and parameter constants inside this dependency
  const seenPortIds = new Set<string>();
  const allocPortId = (desired: string, fallback: string): string => {
    let cid = sanitizeVerilogIdentifier(desired, fallback);
    let idx = 1;
    while (seenPortIds.has(cid)) {
      cid = `${sanitizeVerilogIdentifier(desired, fallback)}_${idx++}`;
    }
    seenPortIds.add(cid);
    return cid;
  };

  for (const b of blocks) {
    if (b.type === 'basic.input') {
      const width = getIceBlockPortWidth(b.data);
      const isClk = Boolean(b.data?.clock);
      const pid = allocPortId(b.data?.name || (isClk ? 'clk' : 'in'), 'in');
      portAliasMap[b.id] = pid;
      if (b.data?.name) portAliasMap[b.data.name] = pid;
      ports.push({
        id: pid,
        name: width > 1 ? `${pid}[${width - 1}:0]` : pid,
        direction: 'input',
        width,
        type: inferIcePortType(pid, width, isClk),
      });
    } else if (b.type === 'basic.output') {
      const width = getIceBlockPortWidth(b.data);
      const pid = allocPortId(b.data?.name || 'out', 'out');
      portAliasMap[b.id] = pid;
      if (b.data?.name) portAliasMap[b.data.name] = pid;
      ports.push({
        id: pid,
        name: width > 1 ? `${pid}[${width - 1}:0]` : pid,
        direction: 'output',
        width,
        type: inferIcePortType(pid, width, false),
      });
    } else if ((b.type === 'basic.constant' || b.type === 'basic.memory') && !b.data?.local) {
      const paramName = allocPortId(b.data?.name || 'PARAM', 'PARAM');
      const parsedParam = parseIceParamValue(b.data?.value);
      portAliasMap[b.id] = paramName;
      if (b.data?.name) portAliasMap[b.data.name] = paramName;
      parameters.push({
        name: paramName,
        type: parsedParam.type,
        defaultValue: parsedParam.value,
        description: `Icestudio dependency parameter '${b.data?.name || paramName}'`,
      });
    }
  }

  const isTimerOrClock = /corazon|heart|timer|clk|pll|prescal|div/i.test(rawTitle);

  // Fast path: Dependency wraps a single `basic.code` block + its I/O + constants
  if (isSimpleDependency(blocks) || depth > 4) {
    const codeBlk = blocks.find((b) => b.type === 'basic.code');
    if (codeBlk) {
      const rawIn = (codeBlk.data?.ports?.in || []).map((p) => {
        const w = parseIcePortWidth(p);
        const id = sanitizeVerilogIdentifier(p.name, 'in');
        return { id, width: w, isClock: inferIcePortType(id, w) === 'clock' };
      });
      const rawOut = (codeBlk.data?.ports?.out || []).map((p) => ({
        id: sanitizeVerilogIdentifier(p.name, 'out'),
        width: parseIcePortWidth(p),
      }));
      const rawParams = (codeBlk.data?.params || []).map((p) => {
        const pname = sanitizeVerilogIdentifier(p.name, 'P');
        const matchingDepParam = parameters.find((dp) => dp.name === pname);
        return {
          name: pname,
          defaultVal: matchingDepParam !== undefined ? String(matchingDepParam.defaultValue) : '0',
        };
      });

      const codeInPorts =
        rawIn.length > 0
          ? rawIn
          : ports
              .filter((p) => p.direction === 'input')
              .map((p) => ({ id: p.id, width: p.width, isClock: p.type === 'clock' }));
      const codeOutPorts =
        rawOut.length > 0
          ? rawOut
          : ports
              .filter((p) => p.direction === 'output')
              .map((p) => ({ id: p.id, width: p.width }));

      // Ensure exposed ports match the compiled code block's exact port IDs
      const mergedPorts: IpPort[] = [
        ...codeInPorts.map((p) => ({
          id: p.id,
          name: p.width > 1 ? `${p.id}[${p.width - 1}:0]` : p.id,
          direction: 'input' as const,
          width: p.width,
          type: inferIcePortType(p.id, p.width, p.isClock),
        })),
        ...codeOutPorts.map((p) => ({
          id: p.id,
          name: p.width > 1 ? `${p.id}[${p.width - 1}:0]` : p.id,
          direction: 'output' as const,
          width: p.width,
          type: inferIcePortType(p.id, p.width, false),
        })),
      ];

      // Remap wire aliases ONLY from dep I/O blocks directly connected to codeBlk
      for (const w of resolvedDepWires) {
        if (w.target.block === codeBlk.id && portAliasMap[w.source.block]) {
          portAliasMap[w.source.block] = sanitizeVerilogIdentifier(w.target.port, portAliasMap[w.source.block]);
        }
        if (w.source.block === codeBlk.id && portAliasMap[w.target.block]) {
          portAliasMap[w.target.block] = sanitizeVerilogIdentifier(w.source.port, portAliasMap[w.target.block]);
        }
      }
      for (const mp of mergedPorts) {
        portAliasMap[mp.id] = mp.id;
      }

      const verilogCode = wrapIceCodeAsVerilogModule(
        baseName,
        codeBlk.data?.code || '',
        codeInPorts,
        codeOutPorts,
        rawParams
      );

      const compiledSimple: CompiledIceModule = {
        moduleName: baseName,
        ownVerilog: verilogCode,
        verilogCode,
        ports: mergedPorts,
        parameters: rawParams.map((rp) => {
          const parsedParam = parseIceParamValue(rp.defaultVal);
          return {
            name: rp.name,
            type: parsedParam.type,
            defaultValue: parsedParam.value,
            description: `Icestudio parameter ${rp.name}`,
          };
        }),
        portAliasMap,
        helperModuleMap: [],
        helperModules: [],
        isTimerOrClock,
      };
      compiledCache.set(depKey, compiledSimple);
      return compiledSimple;
    }
  }

  // Structural composite dependency: compile sub-blocks & instantiate them in wrapper module
  const mergedDeps = { ...rootDeps, ...(depJson.dependencies || {}) };
  const helperModulesByName = new Map<string, string>();
  const subBlockUnits = new Map<string, { unit: CompiledIceModule; instName: string }>();

  for (const b of blocks) {
    if (b.type === 'basic.code') {
      const subName = `${baseName}_${sanitizeVerilogIdentifier(b.data?.name || b.id.slice(0, 6), 'sub')}`;
      const inP = (b.data?.ports?.in || []).map((p) => {
        const w = parseIcePortWidth(p);
        const id = sanitizeVerilogIdentifier(p.name, 'in');
        return { id, width: w, isClock: inferIcePortType(id, w) === 'clock' };
      });
      const outP = (b.data?.ports?.out || []).map((p) => ({
        id: sanitizeVerilogIdentifier(p.name, 'out'),
        width: parseIcePortWidth(p),
      }));
      const paramP = (b.data?.params || []).map((p) => ({
        name: sanitizeVerilogIdentifier(p.name, 'P'),
        defaultVal: '0',
      }));
      const subVer = wrapIceCodeAsVerilogModule(subName, b.data?.code || '', inP, outP, paramP);
      const parsedSub = parseVerilogModule(subVer);
      const alias: Record<string, string> = {};
      for (const sp of parsedSub.ports) alias[sp.id] = sp.id;
      for (const spp of parsedSub.parameters) alias[spp.name] = spp.name;
      const modId = parsedSub.moduleName || subName;
      const unit: CompiledIceModule = {
        moduleName: modId,
        ownVerilog: subVer,
        verilogCode: subVer,
        ports: parsedSub.ports,
        parameters: parsedSub.parameters,
        portAliasMap: alias,
        helperModuleMap: [],
        helperModules: [],
        isTimerOrClock: false,
      };
      subBlockUnits.set(b.id, { unit, instName: `u_${sanitizeVerilogIdentifier(b.id.slice(0, 8), 's')}` });
      helperModulesByName.set(modId, subVer);
    } else if (mergedDeps[b.type]) {
      const subUnit = compileDependencyToVerilog(
        b.type,
        mergedDeps[b.type],
        mergedDeps,
        usedModuleNames,
        depth + 1,
        compiledCache
      );
      subBlockUnits.set(b.id, { unit: subUnit, instName: `u_${sanitizeVerilogIdentifier(b.id.slice(0, 8), 'd')}` });
      helperModulesByName.set(subUnit.moduleName, subUnit.ownVerilog);
      for (const hm of subUnit.helperModuleMap) {
        if (!helperModulesByName.has(hm.moduleName)) {
          helperModulesByName.set(hm.moduleName, hm.verilog);
        }
      }
    }
  }

  // Resolve internal wireless tunnels (outputLabel / inputLabel) inside composite dependency
  const effectiveWires = resolvedDepWires;
  const hasClockPort = ports.some((p) => p.type === 'clock');
  let implicitClkId = ports.find((p) => p.type === 'clock')?.id;

  const netDeclSet = new Set<string>();
  const wireAssignments: string[] = [];
  const sourceWireName = new Map<string, string>();
  const targetWireName = new Map<string, string>();
  const subParamBindings = new Map<string, Record<string, string>>();

  effectiveWires.forEach((w, idx) => {
    const srcBlk = blocks.find((b) => b.id === w.source.block);
    const tgtBlk = blocks.find((b) => b.id === w.target.block);
    if (!srcBlk || !tgtBlk) return;

    const paramOrConstExpr =
      (srcBlk.type === 'basic.constant' || srcBlk.type === 'basic.memory')
        ? !srcBlk.data?.local && portAliasMap[srcBlk.id]
          ? portAliasMap[srcBlk.id]
          : String(srcBlk.data?.value ?? '0').trim() || '0'
        : null;

    if (paramOrConstExpr !== null && subBlockUnits.has(tgtBlk.id)) {
      const sub = subBlockUnits.get(tgtBlk.id)!;
      const mappedPort = sub.unit.portAliasMap[w.target.port] || sanitizeVerilogIdentifier(w.target.port, 'p');
      if (sub.unit.parameters.some((p) => p.name === mappedPort)) {
        const cur = subParamBindings.get(tgtBlk.id) || {};
        cur[mappedPort] = paramOrConstExpr;
        subParamBindings.set(tgtBlk.id, cur);
        return;
      }
    }

    const srcKey = `${w.source.block}:${w.source.port}`;
    let wName = sourceWireName.get(srcKey);
    if (!wName) {
      let width = 1;
      if (srcBlk.type === 'basic.input') {
        const pName = portAliasMap[srcBlk.id];
        width = ports.find((p) => p.id === pName)?.width ?? 1;
        wName = pName;
      } else if (paramOrConstExpr !== null) {
        width = 32;
        wName = `w_const_${idx}`;
        netDeclSet.add(`  wire [31:0] ${wName} = ${paramOrConstExpr};`);
      } else {
        const sub = subBlockUnits.get(srcBlk.id);
        const mappedPort = sub?.unit.portAliasMap[w.source.port] || sanitizeVerilogIdentifier(w.source.port, 'o');
        width = sub?.unit.ports.find((p) => p.id === mappedPort)?.width ?? 1;
        wName = `w_${idx}_${mappedPort}`;
        netDeclSet.add(`  wire ${width > 1 ? `[${width - 1}:0] ` : ''}${wName};`);
      }
      sourceWireName.set(srcKey, wName);
    }

    if (tgtBlk.type === 'basic.output') {
      const outPortId = portAliasMap[tgtBlk.id];
      if (outPortId) wireAssignments.push(`  assign ${outPortId} = ${wName};`);
    } else {
      targetWireName.set(`${w.target.block}:${w.target.port}`, wName);
    }
  });

  // Check if any sub-block has an unwired clock port; if so, expose/wire implicit `clk`
  const subInsts: string[] = [];
  for (const [blkId, { unit, instName }] of subBlockUnits.entries()) {
    const bindings = subParamBindings.get(blkId) || {};
    const pEntries = Object.entries(bindings).map(([k, v]) => `.${k}(${v})`);
    const paramClause = pEntries.length > 0 ? ` #(${pEntries.join(', ')})` : '';
    const conns = unit.ports.map((p) => {
      if (p.direction === 'output') {
        const aliasKeys = Object.keys(unit.portAliasMap).filter((k) => unit.portAliasMap[k] === p.id);
        let w = sourceWireName.get(`${blkId}:${p.id}`);
        if (!w) {
          for (const ak of aliasKeys) {
            w = sourceWireName.get(`${blkId}:${ak}`);
            if (w) break;
          }
        }
        return `    .${p.id}(${w || ''})`;
      }
      const aliasKeys = Object.keys(unit.portAliasMap).filter((k) => unit.portAliasMap[k] === p.id);
      let connected = targetWireName.get(`${blkId}:${p.id}`);
      if (!connected) {
        for (const ak of aliasKeys) {
          connected = targetWireName.get(`${blkId}:${ak}`);
          if (connected) break;
        }
      }
      if (!connected && p.type === 'clock') {
        if (!hasClockPort && !implicitClkId) {
          implicitClkId = allocPortId('clk', 'clk');
          ports.unshift({
            id: implicitClkId,
            name: implicitClkId,
            direction: 'input',
            width: 1,
            type: 'clock',
          });
        }
        connected = implicitClkId || 'clk';
      }
      return `    .${p.id}(${connected || `${p.width}'d0`})`;
    });
    subInsts.push(`  ${unit.moduleName}${paramClause} ${instName} (\n${conns.join(',\n')}\n  );`);
  }

  const topPortDecls = ports.map((p) => {
    const r = p.width > 1 ? `[${p.width - 1}:0] ` : '';
    return `  ${p.direction === 'input' ? 'input  wire' : 'output wire'} ${r}${p.id}`;
  });
  const topParamHeader =
    parameters.length > 0
      ? ` #(\n${parameters.map((p) => `  parameter integer ${p.name} = ${p.defaultValue}`).join(',\n')}\n)`
      : '';

  const wrapperVerilog = `module ${baseName}${topParamHeader} (\n${
    topPortDecls.length > 0 ? topPortDecls.join(',\n') : '  /* no ports */'
  }\n);\n${Array.from(netDeclSet).join('\n')}\n${subInsts.join('\n\n')}\n${wireAssignments.join('\n')}\nendmodule`;

  const helperModuleMap = Array.from(helperModulesByName.entries()).map(([moduleName, verilog]) => ({
    moduleName,
    verilog,
  }));
  const uniqueHelpers = helperModuleMap.map((h) => h.verilog);
  const compiledComposite: CompiledIceModule = {
    moduleName: baseName,
    ownVerilog: wrapperVerilog,
    verilogCode: uniqueHelpers.length > 0 ? `${wrapperVerilog}\n\n${uniqueHelpers.join('\n\n')}` : wrapperVerilog,
    ports,
    parameters,
    portAliasMap,
    helperModuleMap,
    helperModules: uniqueHelpers,
    isTimerOrClock,
  };
  compiledCache.set(depKey, compiledComposite);
  return compiledComposite;
}

function resolveIceLabelTunnels(
  blocks: IceBlock[],
  wires: IceProjectJson['design']['graph']['wires']
): IceProjectJson['design']['graph']['wires'] {
  return resolveIceLabelTunnelsWithNames(blocks, wires).wires;
}

function resolveIceLabelTunnelsWithNames(
  blocks: IceBlock[],
  wires: IceProjectJson['design']['graph']['wires']
): {
  wires: IceProjectJson['design']['graph']['wires'];
  tunnelNames: string[];
} {
  // In real Icestudio .ice files, basic.inputLabel receives a wire from a driver (w.target.block)
  // and basic.outputLabel drives wires into sinks (w.source.block) — opposite of intuitive naming.
  // Indexing both label block types uniformly by wire endpoint direction handles ALL real & test .ice files.
  const labelBlocks = new Map<string, IceBlock>();
  for (const b of blocks) {
    if (b.type === 'basic.outputLabel' || b.type === 'basic.inputLabel') {
      labelBlocks.set(b.id, b);
    }
  }

  const driversByName = new Map<string, Array<{ block: string; port: string }>>();
  const targetsByName = new Map<string, Array<{ block: string; port: string }>>();
  const directWires: IceProjectJson['design']['graph']['wires'] = [];

  for (const w of wires) {
    const srcLbl = labelBlocks.get(w.source.block);
    const tgtLbl = labelBlocks.get(w.target.block);

    if (tgtLbl) {
      const lblName = (tgtLbl.data?.name || 'label').trim();
      const list = driversByName.get(lblName) || [];
      list.push(w.source);
      driversByName.set(lblName, list);
      continue;
    }

    if (srcLbl) {
      const lblName = (srcLbl.data?.name || 'label').trim();
      const list = targetsByName.get(lblName) || [];
      list.push(w.target);
      targetsByName.set(lblName, list);
      continue;
    }

    directWires.push(w);
  }

  const tunnelNames: string[] = [];
  for (const [name, drivers] of driversByName.entries()) {
    const targets = targetsByName.get(name) || [];
    if (drivers.length > 0 && targets.length > 0) {
      tunnelNames.push(name);
      const primaryDriver = drivers[0];
      for (const tgt of targets) {
        directWires.push({ source: primaryDriver, target: tgt });
      }
    }
  }

  return { wires: directWires, tunnelNames };
}

function isValidEcp5Ball(coord: string): boolean {
  return /^[A-T](?:[1-9]|1[0-6])$/i.test(coord.trim());
}

const AUX_COLORLIGHT_INPUT_POOL = ['P11', 'M13', 'P12', 'T3', 'R4', 'L4', 'L5'];

function snapToGrid(value: number, grid = SCHEMATIC_GRID_SIZE): number {
  return snapToSchematicGrid(value, grid);
}

/**
 * Aligns nodes into crisp horizontal bands (matching Icestudio visual rows)
 * snapped to the 20px canvas grid prior to topology refinement.
 */
function spreadOverlappingNodes(nodes: CanvasNode[]): void {
  if (nodes.length === 0) return;

  const MIN_DX = SCHEMATIC_COL_STEP;
  const MIN_BAND_GAP_Y = 220;
  const MAX_BAND_GAP_Y = 240;
  const BAND_MERGE_THRESHOLD_Y = 56;

  // Group nodes into horizontal visual bands by proximity in Y
  const sortedByY = [...nodes].sort((a, b) => a.y - b.y || a.x - b.x);
  const bands: CanvasNode[][] = [];

  for (const n of sortedByY) {
    const lastBand = bands[bands.length - 1];
    if (lastBand && Math.abs(n.y - lastBand[0].y) <= BAND_MERGE_THRESHOLD_Y) {
      lastBand.push(n);
    } else {
      bands.push([n]);
    }
  }

  let prevBandY = -Infinity;
  for (const band of bands) {
    const avgY = Math.round(band.reduce((acc, n) => acc + n.y, 0) / band.length);
    const targetY =
      prevBandY === -Infinity
        ? snapToGrid(Math.min(Math.max(avgY, 60), 100))
        : snapToGrid(Math.min(Math.max(avgY, prevBandY + MIN_BAND_GAP_Y), prevBandY + MAX_BAND_GAP_Y));
    band.sort((a, b) => a.x - b.x || a.id.localeCompare(b.id));

    let prevX = -Infinity;
    for (const n of band) {
      n.y = targetY;
      n.x = snapToGrid(prevX === -Infinity ? n.x : Math.max(n.x, prevX + MIN_DX));
      prevX = n.x;
    }
    prevBandY = targetY;
  }
}

const IMPORT_GLOBAL_CTRL_REGEX = /^(clk|clka|clkb|clock|clk_in|clk_25m|clk_50m|rst|rst_n|reset|resetn|load|tic|en|ce)$/i;

/**
 * Topology-aware schematic refiner for imported Icestudio (.ice) graphs.
 * Preserves the original top/middle/bottom spatial flow while:
 *  - Assigning strict forward left-to-right columns so dependent gates (e.g. TFF -> NOT)
 *    never sit directly underneath their driver and cause backward U-turn loops.
 *  - Right-packing leaf sources/constants (e.g. Bit-1 -> AND, CONST 500 -> Heartbeat)
 *    adjacent to their consumers for short 0-bend wires.
 *  - Centering merge gates (e.g. AND, OR) between their inputs and aligning single-input
 *    chains straight horizontally.
 *  - Spacing columns adaptively using computeMinCorridorGap() on the exact 20px grid.
 */
function refineImportedIceLayout(nodes: CanvasNode[], wires: CanvasWire[]): void {
  if (nodes.length === 0) return;

  const noteNodes = nodes.filter((n) => n.blockId === 'basic_info');
  const hwNodes = nodes.filter((n) => n.blockId !== 'basic_info');

  if (noteNodes.length > 0 && hwNodes.length === 0) {
    const minNoteX = noteNodes.reduce((m, n) => Math.min(m, n.x), Infinity);
    const minNoteY = noteNodes.reduce((m, n) => Math.min(m, n.y), Infinity);
    const shiftX = Number.isFinite(minNoteX) ? 40 - minNoteX : 0;
    const shiftY = Number.isFinite(minNoteY) ? 40 - minNoteY : 0;
    for (const n of noteNodes) {
      n.x = Math.max(0, snapToGrid(n.x + shiftX));
      n.y = Math.max(0, snapToGrid(n.y + shiftY));
    }
    return;
  }

  if (noteNodes.length > 0) {
    // Refine hardware nodes strictly by themselves first, then park notes cleanly above
    refineImportedIceLayout(hwNodes, wires);
    let noteCursorX = 40;
    let noteRowY = 40;
    let rowMaxH = 0;
    const maxRowWidth = 1400;
    for (const note of noteNodes) {
      const nw = snapToGrid(note.width ?? 360);
      const nh = snapToGrid(note.height ?? 180);
      if (noteCursorX > 40 && noteCursorX + nw > maxRowWidth) {
        noteCursorX = 40;
        noteRowY = snapToGrid(noteRowY + rowMaxH + 40);
        rowMaxH = 0;
      }
      note.x = noteCursorX;
      note.y = noteRowY;
      noteCursorX = snapToGrid(noteCursorX + nw + 40);
      rowMaxH = Math.max(rowMaxH, nh);
    }
    const notesBottom = snapToGrid(noteRowY + rowMaxH + 60);
    const minHwY = hwNodes.reduce((m, n) => Math.min(m, n.y), Infinity);
    const shiftY = Number.isFinite(minHwY) && minHwY < notesBottom ? snapToGrid(notesBottom - minHwY) : 0;
    if (shiftY > 0) {
      for (const n of hwNodes) n.y += shiftY;
    }
    return;
  }

  const nodeMap = new Map<string, CanvasNode>();
  const origX = new Map<string, number>();
  const origY = new Map<string, number>();
  const heightOf = new Map<string, number>();

  for (const n of nodes) {
    nodeMap.set(n.id, n);
    origX.set(n.id, n.x);
    origY.set(n.id, n.y);
    const ports = n.portsOverride || [];
    const ins = ports.filter((p) => p.direction === 'input' || p.direction === 'inout').length;
    const outs = ports.filter((p) => p.direction === 'output' || p.direction === 'inout').length;
    heightOf.set(n.id, getSchematicNodeHeight(ins, outs));
  }

  const validWires = wires.filter(
    (w) => w.sourceNodeId !== w.targetNodeId && nodeMap.has(w.sourceNodeId) && nodeMap.has(w.targetNodeId)
  );
  if (validWires.length === 0) {
    spreadOverlappingNodes(nodes);
    return;
  }

  const outDeg = new Map<string, number>();
  for (const w of validWires) outDeg.set(w.sourceNodeId, (outDeg.get(w.sourceNodeId) || 0) + 1);

  const isGlobalClockSource = (n: CanvasNode): boolean =>
    n.id === 'ice-sys-clk' ||
    n.id === 'ice-sys-pll' ||
    (n.blockId === 'ice_input_pin' && Boolean(n.parameterValues?.CLOCK));

  const isCtrlFanoutEdge = (w: CanvasWire): boolean => {
    const src = nodeMap.get(w.sourceNodeId)!;
    if (isGlobalClockSource(src)) return true;
    const deg = outDeg.get(w.sourceNodeId) || 0;
    return deg >= 3 && IMPORT_GLOBAL_CTRL_REGEX.test(w.targetPortId);
  };

  // Partition forward dataflow edges vs global clock/control fanout edges
  const outData = new Map<string, CanvasWire[]>();
  const inData = new Map<string, CanvasWire[]>();
  const inDataDeg = new Map<string, number>();
  nodes.forEach((n) => {
    outData.set(n.id, []);
    inData.set(n.id, []);
    inDataDeg.set(n.id, 0);
  });

  for (const w of validWires) {
    if (isCtrlFanoutEdge(w)) continue;
    outData.get(w.sourceNodeId)!.push(w);
    inData.get(w.targetNodeId)!.push(w);
    inDataDeg.set(w.targetNodeId, (inDataDeg.get(w.targetNodeId) || 0) + 1);
  }

  // Sort outgoing edges to follow original Icestudio left-to-right flow
  for (const n of nodes) {
    const sx = origX.get(n.id)!;
    outData.get(n.id)!.sort((wa, wb) => {
      const aFwd = origX.get(wa.targetNodeId)! >= sx ? 0 : 1;
      const bFwd = origX.get(wb.targetNodeId)! >= sx ? 0 : 1;
      if (aFwd !== bFwd) return aFwd - bFwd;
      const dx = origX.get(wa.targetNodeId)! - origX.get(wb.targetNodeId)!;
      if (Math.abs(dx) > 10) return dx;
      return origY.get(wa.targetNodeId)! - origY.get(wb.targetNodeId)!;
    });
  }

  // 1. Cycle-safe DFS on dataflow edges (breaks sequential ring feedback cleanly at back-edge)
  const backEdgeTargets = new Set<string>();
  const hasAnyBackEdge = new Set<string>();
  for (const w of validWires) {
    if (isCtrlFanoutEdge(w)) continue;
    if (origX.get(w.sourceNodeId)! > origX.get(w.targetNodeId)! + 20) {
      backEdgeTargets.add(w.targetNodeId);
    }
  }

  const visitState = new Map<string, 0 | 1 | 2>();
  nodes.forEach((n) => visitState.set(n.id, 0));
  const dagOut = new Map<string, string[]>();
  const dagIn = new Map<string, string[]>();
  nodes.forEach((n) => {
    dagOut.set(n.id, []);
    dagIn.set(n.id, []);
  });

  const canReach = (fromId: string, toId: string): boolean => {
    if (fromId === toId) return true;
    const seen = new Set<string>([fromId]);
    const st = [fromId];
    while (st.length > 0) {
      const cur = st.pop()!;
      for (const nxt of dagOut.get(cur) || []) {
        if (nxt === toId) return true;
        if (!seen.has(nxt)) {
          seen.add(nxt);
          st.push(nxt);
        }
      }
    }
    return false;
  };

  const dfsOrder = [...nodes].sort((a, b) => {
    const aBack = backEdgeTargets.has(a.id) ? 0 : 1;
    const bBack = backEdgeTargets.has(b.id) ? 0 : 1;
    const aZero = (inDataDeg.get(a.id) || 0) === 0 ? 0 : 1;
    const bZero = (inDataDeg.get(b.id) || 0) === 0 ? 0 : 1;
    if (aZero !== bZero) return aZero - bZero;
    if (aBack !== bBack) return aBack - bBack;
    const dx = origX.get(a.id)! - origX.get(b.id)!;
    if (Math.abs(dx) > 10) return dx;
    return origY.get(a.id)! - origY.get(b.id)!;
  });

  const edgeKeySet = new Set<string>();
  const dagEdges: Array<{ source: string; target: string }> = [];

  const dfs = (u: string) => {
    visitState.set(u, 1);
    for (const w of outData.get(u) || []) {
      const v = w.targetNodeId;
      const st = visitState.get(v);
      if (st === 1) {
        hasAnyBackEdge.add(v);
        continue;
      }
      const ek = `${u}->${v}`;
      if (!edgeKeySet.has(ek) && !canReach(v, u)) {
        edgeKeySet.add(ek);
        dagEdges.push({ source: u, target: v });
        dagOut.get(u)!.push(v);
        dagIn.get(v)!.push(u);
      }
      if (st === 0) dfs(v);
    }
    visitState.set(u, 2);
  };

  for (const n of dfsOrder) {
    if ((inDataDeg.get(n.id) || 0) === 0 && visitState.get(n.id) === 0) dfs(n.id);
  }
  for (const n of dfsOrder) {
    if (backEdgeTargets.has(n.id) && visitState.get(n.id) === 0) dfs(n.id);
  }
  for (const n of dfsOrder) {
    if (visitState.get(n.id) === 0) dfs(n.id);
  }

  // 2. Longest-path topological rank assignment on data DAG (strict forward flow, zero U-turns)
  const rank = new Map<string, number>();
  nodes.forEach((n) => rank.set(n.id, 0));
  for (let pass = 0; pass < nodes.length; pass++) {
    let changed = false;
    for (const e of dagEdges) {
      const needed = (rank.get(e.source) ?? 0) + 1;
      if ((rank.get(e.target) ?? 0) < needed) {
        rank.set(e.target, needed);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Right-pack nodes with topological slack directly left of their earliest consumer (ALAP)
  // in reverse order so multi-stage feeder chains (e.g. CONST 500 -> Heartbeat -> AND_1)
  // and slack branches (e.g. Bit-1 -> AND_2 -> OR) stay compact with zero extra column crossings.
  for (let pass = 0; pass < nodes.length; pass++) {
    let changed = false;
    for (const n of nodes) {
      if (isGlobalClockSource(n) || hasAnyBackEdge.has(n.id)) continue;
      const outs = dagOut.get(n.id) || [];
      if (outs.length === 0) continue;
      const minChildRank = Math.min(...outs.map((tid) => rank.get(tid) ?? 1));
      const targetRank = Math.max(0, minChildRank - 1);
      if (targetRank > (rank.get(n.id) ?? 0)) {
        rank.set(n.id, targetRank);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Ensure implicit global clock / PLL sit cleanly left of all their consumers
  const sysClk = nodes.find((n) => n.id === 'ice-sys-clk');
  const sysPll = nodes.find((n) => n.id === 'ice-sys-pll');
  if (sysClk) {
    const clkConsumers = validWires
      .filter((w) => w.sourceNodeId === sysClk.id && w.targetNodeId !== 'ice-sys-pll')
      .map((w) => w.targetNodeId);
    if (sysPll) {
      const pllConsumers = validWires
        .filter((w) => w.sourceNodeId === sysPll.id)
        .map((w) => w.targetNodeId);
      const minCons = pllConsumers.length > 0 ? Math.min(...pllConsumers.map((id) => rank.get(id) ?? 2)) : 2;
      if (minCons < 2) {
        const shift = 2 - minCons;
        for (const n of nodes) {
          if (n.id !== sysClk.id && n.id !== sysPll.id) rank.set(n.id, (rank.get(n.id) ?? 0) + shift);
        }
      }
      rank.set(sysPll.id, 1);
      rank.set(sysClk.id, 0);
    } else if (clkConsumers.length > 0) {
      const minCons = Math.min(...clkConsumers.map((id) => rank.get(id) ?? 1));
      if (minCons < 1) {
        const shift = 1 - minCons;
        for (const n of nodes) {
          if (n.id !== sysClk.id) rank.set(n.id, (rank.get(n.id) ?? 0) + shift);
        }
      }
      rank.set(sysClk.id, 0);
    }
  }

  // Normalize ranks to dense consecutive integers 0..totalCols-1
  const distinctRanks = Array.from(new Set(nodes.map((n) => rank.get(n.id) ?? 0))).sort((a, b) => a - b);
  const denseRank = new Map<number, number>();
  distinctRanks.forEach((r, i) => denseRank.set(r, i));
  nodes.forEach((n) => rank.set(n.id, denseRank.get(rank.get(n.id) ?? 0) ?? 0));
  const totalCols = distinctRanks.length;

  // 3. Adaptive compact column X coordinates honoring computeMinCorridorGap()
  const colX: number[] = new Array(totalCols).fill(40);
  const baseGap = SCHEMATIC_PORT_STUB_LEN * 2 + SCHEMATIC_GRID_SIZE * 4; // 120px compact gap (step = 420px)
  const medGap = SCHEMATIC_PORT_STUB_LEN * 2 + SCHEMATIC_GRID_SIZE * 5; // 140px gap (step = 440px)
  const denseGap = SCHEMATIC_COL_STEP - SCHEMATIC_NODE_WIDTH; // 180px gap (step = 480px)

  for (let c = 0; c < totalCols - 1; c++) {
    const crossingNets = new Set<string>();
    for (const w of validWires) {
      const sr = rank.get(w.sourceNodeId) ?? 0;
      const tr = rank.get(w.targetNodeId) ?? 0;
      if (Math.min(sr, tr) <= c && Math.max(sr, tr) > c) {
        crossingNets.add(`${w.sourceNodeId}:${w.sourcePortId}`);
      }
    }
    const cnt = crossingNets.size;
    const minReq = computeMinCorridorGap(cnt);
    const desired = cnt >= 5 ? denseGap : cnt >= 3 ? medGap : baseGap;
    const gap = Math.max(desired, minReq);
    colX[c + 1] = snapToGrid(colX[c] + SCHEMATIC_NODE_WIDTH + gap);
  }

  for (const n of nodes) {
    n.x = colX[rank.get(n.id) ?? 0];
  }

  // 4. Preserve horizontal sibling rows from original Icestudio Y (e.g. DFF0..3 + NOT, LED0..3)
  const colBuckets: CanvasNode[][] = Array.from({ length: totalCols }, () => []);
  for (const n of nodes) colBuckets[rank.get(n.id) ?? 0].push(n);

  // Order nodes inside each column top-to-bottom matching original Icestudio vertical intent
  for (let c = 0; c < totalCols; c++) {
    colBuckets[c].sort((a, b) => {
      const dy = origY.get(a.id)! - origY.get(b.id)!;
      if (Math.abs(dy) > 10) return dy;
      return a.id.localeCompare(b.id);
    });
  }

  // Group real data nodes that were originally aligned on the same horizontal Icestudio Y band
  // (exclude synthetic global clock/PLL sources so they never hijack a data spine row like PUSHBUTTON -> Button-tic -> TFF)
  const sortedByOrigY = nodes
    .filter((n) => !isGlobalClockSource(n))
    .sort((a, b) => origY.get(a.id)! - origY.get(b.id)!);
  const origBands: CanvasNode[][] = [];
  for (const n of sortedByOrigY) {
    const last = origBands[origBands.length - 1];
    if (last && Math.abs(origY.get(n.id)! - origY.get(last[0].id)!) <= 40) {
      last.push(n);
    } else {
      origBands.push([n]);
    }
  }
  const siblingBandOf = new Map<string, number>();
  origBands.forEach((b, bi) => {
    if (b.length >= 2) b.forEach((n) => siblingBandOf.set(n.id, bi));
  });

  // Check if a horizontal band represents a real sequential/parallel spine (>= 3 sibling nodes in distinct cols)
  const isStrongSpineBand = new Set<number>();
  origBands.forEach((b, bi) => {
    const distinctCols = new Set(b.map((n) => rank.get(n.id) ?? 0)).size;
    if (distinctCols >= 3) isStrongSpineBand.add(bi);
  });

  // Assign clean initial Y coordinates compressed vertically (compact 60px gap between stacked nodes)
  const MIN_NODE_GAP_Y = 60;
  const curY = new Map<string, number>();
  for (const n of nodes) curY.set(n.id, origY.get(n.id)!);

  // De-overlap each column while preserving original Icestudio top-to-bottom intent
  // (prevents branches like AND_2 from inverting above AND_1 and crossing wires).
  const deoverlapColumn = (col: CanvasNode[], preserveOrigOrder = true) => {
    if (col.length === 0) return;
    col.sort((a, b) => {
      if (preserveOrigOrder) {
        const dyOrig = origY.get(a.id)! - origY.get(b.id)!;
        if (Math.abs(dyOrig) > 10) return dyOrig;
      }
      const da = curY.get(a.id)!;
      const db = curY.get(b.id)!;
      if (Math.abs(da - db) > 4) return da - db;
      return origY.get(a.id)! - origY.get(b.id)!;
    });
    for (let i = 1; i < col.length; i++) {
      const prev = col[i - 1];
      const curr = col[i];
      const minY = curY.get(prev.id)! + (heightOf.get(prev.id) ?? 140) + MIN_NODE_GAP_Y;
      if (curY.get(curr.id)! < minY) {
        curY.set(curr.id, snapToGrid(minY));
      }
    }
  };

  // Compress raw vertical band gaps first so disconnected rows don't leave huge empty space
  const distinctBandCenters: Array<{ nodes: CanvasNode[]; avgY: number }> = origBands.map((b) => ({
    nodes: b,
    avgY: b.reduce((s, n) => s + origY.get(n.id)!, 0) / b.length,
  }));
  let compactY = 40;
  let prevBandBottom = -Infinity;
  for (const band of distinctBandCenters) {
    const maxH = Math.max(...band.nodes.map((n) => heightOf.get(n.id) ?? 140));
    const y = prevBandBottom === -Infinity ? compactY : snapToGrid(prevBandBottom + 60);
    for (const n of band.nodes) curY.set(n.id, y);
    prevBandBottom = y + maxH;
  }

  // Backward pass helper: pull leaf sources, constants, and constant-fed single-output generators (like Heartbeat)
  const isCompactFeeder = (n: CanvasNode): boolean => {
    const ins = dagIn.get(n.id) || [];
    if (ins.length === 0 || n.blockId === 'ice_constant') return true;
    const byId = new Map(nodes.map((node) => [node.id, node]));
    return ins.every((pid) => {
      const p = byId.get(pid);
      return p !== undefined && (p.blockId === 'ice_constant' || (dagIn.get(pid) || []).length === 0);
    });
  };

  // Iterative bend-minimizing alignment passes (left-to-right centering + right-to-left leaf/feeder pull)
  for (let iter = 0; iter < 5; iter++) {
    // Forward pass: align single-input nodes straight with their driver; center merge gates between inputs
    for (let c = 1; c < totalCols; c++) {
      const col = colBuckets[c];
      for (const n of col) {
        const bi = siblingBandOf.get(n.id);
        if (bi !== undefined && isStrongSpineBand.has(bi)) continue; // keep horizontal spine/LED rows dead flat!
        const drivers = (dagIn.get(n.id) || []).filter((pid) => (rank.get(pid) ?? 0) < c);
        if (drivers.length === 1) {
          curY.set(n.id, snapToGrid(curY.get(drivers[0])!));
        } else if (drivers.length >= 2) {
          const avg = drivers.reduce((s, pid) => s + curY.get(pid)!, 0) / drivers.length;
          curY.set(n.id, snapToGrid(avg));
        }
      }
      deoverlapColumn(col, true);
    }

    // Backward pass: align single-output leaf sources / constants / constant-fed generators with their consumer
    for (let c = totalCols - 2; c >= 0; c--) {
      const col = colBuckets[c];
      for (const n of col) {
        const bi = siblingBandOf.get(n.id);
        if (bi !== undefined && isStrongSpineBand.has(bi)) continue;
        if (isGlobalClockSource(n)) continue;
        const outs = (dagOut.get(n.id) || []).filter((tid) => (rank.get(tid) ?? 0) > c);
        if (outs.length === 1 && isCompactFeeder(n)) {
          curY.set(n.id, snapToGrid(curY.get(outs[0])!));
        }
      }
      deoverlapColumn(col, true);
    }
  }

  // Re-lock strong horizontal spine bands (e.g. DFF0..3 + NOT, LED0..3) to exact shared Y baseline
  origBands.forEach((b, bi) => {
    if (!isStrongSpineBand.has(bi)) return;
    const avg = snapToGrid(b.reduce((s, n) => s + curY.get(n.id)!, 0) / b.length);
    for (const n of b) curY.set(n.id, avg);
  });

  // Final de-overlap keeping strong spine nodes anchored at their baseline
  // (synthetic global clock/PLL sources yield below spine nodes so input pins stay flat on the spine row)
  for (let c = 0; c < totalCols; c++) {
    const col = colBuckets[c];
    if (col.length <= 1) continue;
    col.sort((a, b) => {
      const aClk = isGlobalClockSource(a) ? 1 : 0;
      const bClk = isGlobalClockSource(b) ? 1 : 0;
      const aSpine = siblingBandOf.has(a.id) && isStrongSpineBand.has(siblingBandOf.get(a.id)!);
      const bSpine = siblingBandOf.has(b.id) && isStrongSpineBand.has(siblingBandOf.get(b.id)!);
      if (aClk !== bClk && (aSpine || bSpine)) return aClk - bClk;
      const da = curY.get(a.id)!;
      const db = curY.get(b.id)!;
      if (Math.abs(da - db) > 4) return da - db;
      return origY.get(a.id)! - origY.get(b.id)!;
    });
    // Push non-spine nodes out of the way of spine nodes cleanly
    for (let i = 1; i < col.length; i++) {
      const prev = col[i - 1];
      const curr = col[i];
      const minY = curY.get(prev.id)! + (heightOf.get(prev.id) ?? 140) + MIN_NODE_GAP_Y;
      if (curY.get(curr.id)! < minY) {
        const prevIsSpine = siblingBandOf.has(prev.id) && isStrongSpineBand.has(siblingBandOf.get(prev.id)!);
        const currIsSpine = siblingBandOf.has(curr.id) && isStrongSpineBand.has(siblingBandOf.get(curr.id)!);
        if (!prevIsSpine && currIsSpine) {
          const shiftUp = curY.get(curr.id)! - (heightOf.get(prev.id) ?? 140) - MIN_NODE_GAP_Y;
          curY.set(prev.id, snapToGrid(shiftUp));
        } else {
          curY.set(curr.id, snapToGrid(minY));
        }
      }
    }
  }

  // Normalize global minX = 40, minY = 40 on exact 20px grid
  const minFinalX = Math.min(...nodes.map((n) => n.x));
  const minFinalY = Math.min(...nodes.map((n) => curY.get(n.id)!));
  for (const n of nodes) {
    n.x = snapToGrid(n.x - minFinalX + 40);
    n.y = snapToGrid(curY.get(n.id)! - minFinalY + 40);
  }
}

export function migrateIceToEcp5WithReport(
  summary: ParsedIceSummary,
  opts: IceMigrationOptions
): IceMigrationReport {
  const json = summary.rawJson;
  const board = COLORLIGHT_BOARDS[opts.targetRevision];

  // Exact restore for projects exported natively from MY FPGA STUDIO
  if (json.ecp5_extensions && json.design.graph.blocks.every((b) => b.type.startsWith('ecp5.'))) {
    const restoredNodes: CanvasNode[] = json.design.graph.blocks.map((b) => {
      const paramObj: Record<string, string | number | boolean> = {};
      for (const p of b.data?.params || []) {
        if (p.value === 'true') paramObj[p.name] = true;
        else if (p.value === 'false') paramObj[p.name] = false;
        else if (p.value !== undefined && !Number.isNaN(Number(p.value)) && p.value !== '') paramObj[p.name] = Number(p.value);
        else if (p.value !== undefined) paramObj[p.name] = p.value;
      }
      if (b.type === 'basic.info') {
        const rawW = Number(b.size?.width);
        const rawH = Number(b.size?.height);
        return {
          id: b.id,
          blockId: 'basic_info',
          instanceName: b.data?.name || `note_${b.id.slice(0, 6)}`,
          x: Math.max(0, snapToGrid(b.position?.x ?? 40)),
          y: Math.max(0, snapToGrid(b.position?.y ?? 40)),
          width: Number.isFinite(rawW) && rawW > 0 ? snapToGrid(Math.max(220, Math.min(960, rawW))) : 360,
          height: Number.isFinite(rawH) && rawH > 0 ? snapToGrid(Math.max(100, Math.min(960, rawH))) : 180,
          parameterValues: { INFO: String(b.data?.info ?? paramObj.INFO ?? '') },
        };
      }
      return {
        id: b.id,
        blockId: b.type.replace(/^ecp5\./, ''),
        instanceName: b.data?.name || b.id,
        x: snapToGrid(b.position?.x ?? 100),
        y: snapToGrid(b.position?.y ?? 120),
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

    const project: FpgaProject = {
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

    return {
      project,
      importedNodeCount: restoredNodes.length,
      resolvedTunnels: [],
      implicitClockTargets: 0,
      pllInjected: false,
      preservedPins: project.pins.map((p) => `${p.signalName}→${p.physicalPin}`),
      remappedPins: [],
      warnings: [],
    };
  }

  // =========================================================================
  // REAL 1:1 ICESTUDIO (.ice) -> ECP5 GRAPH COMPILER (ZERO INVENTED LOGIC)
  // =========================================================================
  const blocks = json.design.graph.blocks || [];
  const rawWires = json.design.graph.wires || [];
  const deps = json.dependencies || {};
  const isColorlightSource = /colorlight/i.test(json.design.board || '');

  const { wires: resolvedIceWires, tunnelNames } = resolveIceLabelTunnelsWithNames(blocks, rawWires);

  // Normalize layout bounding box from Icestudio pixels into spacious Canvas coordinates
  const activePosBlocks = blocks.filter(
    (b) => b.type !== 'basic.info' && b.type !== 'basic.inputLabel' && b.type !== 'basic.outputLabel'
  );
  const minX = activePosBlocks.reduce((m, b) => Math.min(m, b.position?.x ?? 0), Infinity);
  const minY = activePosBlocks.reduce((m, b) => Math.min(m, b.position?.y ?? 0), Infinity);
  const baseOffsetX = Number.isFinite(minX) ? minX : 0;
  const baseOffsetY = Number.isFinite(minY) ? minY : 0;

  const nodes: CanvasNode[] = [];
  const pins: PinAssignment[] = [];
  const usedSignals = new Set<string>();
  const usedPins = new Set<string>();
  const preservedPins: string[] = [];
  const remappedPins: Array<{ signal: string; fromPin: string; toPin: string; reason: string }> = [];
  const warnings: string[] = [];

  const allocSignalName = (desired: string, fallback: string): string => {
    const clean = sanitizeVerilogIdentifier(desired.toLowerCase(), fallback);
    if (!usedSignals.has(clean)) {
      usedSignals.add(clean);
      return clean;
    }
    let idx = 1;
    while (usedSignals.has(`${clean}_${idx}`)) idx++;
    const unique = `${clean}_${idx}`;
    usedSignals.add(unique);
    return unique;
  };

  // Build revision-aware pin pools:
  // - Buttons / inputs default to board.key1Pin (R7 on v8.2/v8.0/v6.0, M13 on v7.1)
  // - Single output (1 LED) uses onboard LED1 (T6 on v8.2/v8.0/v6.0)
  // - Multiple outputs (>1 LED) ALL map cleanly to J1 HUB75 pins instead of mixing T6 + J1
  const j1 = board.hub75Headers[0].pins;
  const j1OutputPool = [
    j1.r0, j1.g0, j1.b0, j1.r1, j1.g1, j1.b1,
    j1.a, j1.b, j1.clk, j1.lat, j1.oe, j1.c, j1.d, j1.e,
  ].filter((p, idx, arr) => Boolean(p) && arr.indexOf(p) === idx);
  const j1PinSet = new Set(j1OutputPool.map((p) => p.toUpperCase()));
  const totalOutputPins = blocks.reduce((sum, blk) => {
    if (blk.type !== 'basic.output') return sum;
    return sum + (blk.data?.pins && blk.data.pins.length > 0 ? blk.data.pins.length : 1);
  }, 0);
  const hasUnassignedOutputPin = blocks.some((blk) => {
    if (blk.type !== 'basic.output') return false;
    const pinEntries = blk.data?.pins && blk.data.pins.length > 0 ? blk.data.pins : [{ value: '' }];
    return pinEntries.some((pe) => !(pe?.value || '').trim());
  });
  const outputPinPool =
    totalOutputPins > 1
      ? [...j1OutputPool, board.led1Pin]
      : [board.led1Pin, ...j1OutputPool];
  const inputPinPool = [
    board.key1Pin,
    ...AUX_COLORLIGHT_INPUT_POOL.filter((p) => p !== board.key1Pin),
  ];

  const allocPhysicalPin = (
    preferred: string | undefined,
    dir: 'INPUT' | 'OUTPUT',
    isClock: boolean,
    sigName: string
  ): string => {
    const cleanPref = (preferred || '').trim().toUpperCase();
    const shouldGroupMultiOutputOnJ1 =
      dir === 'OUTPUT' &&
      totalOutputPins > 1 &&
      hasUnassignedOutputPin &&
      cleanPref === board.led1Pin;
    if (
      isColorlightSource &&
      isValidEcp5Ball(cleanPref) &&
      !usedPins.has(cleanPref) &&
      !shouldGroupMultiOutputOnJ1
    ) {
      usedPins.add(cleanPref);
      preservedPins.push(`${sigName}→${cleanPref}`);
      return cleanPref;
    }
    if (isClock && !usedPins.has(board.oscPin)) {
      usedPins.add(board.oscPin);
      if (cleanPref !== board.oscPin) {
        remappedPins.push({
          signal: sigName,
          fromPin: cleanPref || 'unassigned',
          toPin: board.oscPin,
          reason: `Mapped clock pin to Colorlight ${opts.targetRevision} 25MHz OSC (${board.oscPin})`,
        });
      }
      return board.oscPin;
    }
    const pool = dir === 'OUTPUT' ? outputPinPool : inputPinPool;
    const picked = pool.find((p) => !usedPins.has(p)) || (dir === 'OUTPUT' ? board.led1Pin : board.key1Pin);
    usedPins.add(picked);
    remappedPins.push({
      signal: sigName,
      fromPin: cleanPref || 'unassigned',
      toPin: picked,
      reason: shouldGroupMultiOutputOnJ1
        ? `Moved '${cleanPref}' to HUB75 J1 (${picked}) so all ${totalOutputPins} outputs stay grouped on J1`
        : cleanPref
        ? isColorlightSource
          ? `Pin '${cleanPref}' already used; reassigned to ${picked}`
          : dir === 'OUTPUT' && totalOutputPins > 1
          ? `Converted ${json.design.board || 'source'} pin '${cleanPref}' to HUB75 J1 (${picked}) so all ${totalOutputPins} outputs stay grouped on J1`
          : `Converted ${json.design.board || 'source'} pin '${cleanPref}' to Colorlight ${picked}`
        : `Unassigned pin in .ice; auto-assigned to Colorlight ${picked}`,
    });
    return picked;
  };

  // Track port aliasing & parameters per node so top-level .ice wires bind accurately
  const nodePortAliases = new Map<string, Record<string, string>>();
  const nodeParamNames = new Map<string, Set<string>>();
  const usedModuleNames = new Set<string>();
  const compiledDepCache = new Map<string, CompiledIceModule>();

  // Sort blocks in natural spatial reading order (band-by-band top-to-bottom, left-to-right)
  // so multi-LED / I/O blocks receive clean ordered names (led, led_1, led_2, led_3)
  const orderedBlocks = [...blocks].sort((a, b) => {
    const ay = Math.round((a.position?.y ?? 0) / 100);
    const by = Math.round((b.position?.y ?? 0) / 100);
    if (ay !== by) return ay - by;
    return (a.position?.x ?? 0) - (b.position?.x ?? 0);
  });

  for (const b of orderedBlocks) {
    if (b.type === 'basic.inputLabel' || b.type === 'basic.outputLabel') {
      continue;
    }

    if (b.type === 'basic.info') {
      const infoText = String(b.data?.info ?? '');
      if (!infoText.trim()) continue;
      const noteIdx = nodes.filter((n) => n.blockId === 'basic_info').length + 1;
      const rawW = Number(b.size?.width);
      const rawH = Number(b.size?.height);
      const noteWidth =
        Number.isFinite(rawW) && rawW > 0
          ? snapToGrid(Math.max(220, Math.min(960, rawW)))
          : 360;
      const noteHeight =
        Number.isFinite(rawH) && rawH > 0
          ? snapToGrid(Math.max(100, Math.min(960, rawH)))
          : 180;
      nodes.push({
        id: b.id,
        blockId: 'basic_info',
        instanceName: `note_${noteIdx}`,
        titleOverride: b.data?.name || `Markdown Note ${noteIdx}`,
        x: Math.max(0, snapToGrid((b.position?.x ?? 0) - baseOffsetX + 40)),
        y: Math.max(0, snapToGrid((b.position?.y ?? 0) - baseOffsetY + 40)),
        width: noteWidth,
        height: noteHeight,
        parameterValues: { INFO: infoText },
      });
      continue;
    }

    const x = snapToGrid(((b.position?.x ?? 0) - baseOffsetX) * 2.2 + 40);
    const y = snapToGrid(((b.position?.y ?? 0) - baseOffsetY) * 1.4 + 60);

    // 1. Physical / Clock Input Block
    if (b.type === 'basic.input') {
      const pinEntries = b.data?.pins && b.data.pins.length > 0 ? b.data.pins : [{ name: b.data?.name || 'in', value: '' }];
      const width = pinEntries.length;
      const isClk = Boolean(b.data?.clock);
      const baseSig = b.data?.name || (isClk ? 'clk_25m' : 'in');
      const sigList: string[] = [];

      pinEntries.forEach((pe, idx) => {
        const desiredSig = width > 1 ? `${baseSig}_${idx}` : baseSig;
        const sigName = allocSignalName(desiredSig, 'in');
        const physPin = allocPhysicalPin(pe.value, 'INPUT', isClk && idx === 0, sigName);
        sigList.push(sigName);
        const isKey1 = !isClk && physPin.toUpperCase() === board.key1Pin.toUpperCase();
        pins.push({
          id: `pin_${b.id}_${idx}`,
          signalName: sigName,
          physicalPin: physPin,
          ioStandard: 'LVCMOS33',
          direction: 'INPUT',
          pullMode: isClk ? 'NONE' : 'UP',
          bufferType: isClk
            ? `Direct (${board.oscFreqMhz}MHz Y1 OSC)`
            : isKey1
            ? 'Direct (J28 KEY+ Button)'
            : 'Direct (Input)',
          connector: isClk ? 'Y1 OSC' : isKey1 ? 'J28 KEY1' : 'GPIO',
        });
      });

      const primaryPin = pins[pins.length - sigList.length]?.physicalPin || board.key1Pin;
      nodes.push({
        id: b.id,
        blockId: 'ice_input_pin',
        instanceName: sigList[0],
        titleOverride: `${isClk ? 'CLK' : 'IN'}: ${b.data?.name || sigList[0]} [${primaryPin}]`,
        colorThemeOverride: 'teal',
        symbolKeyOverride: isClk ? 'sine_pll' : 'pullup_switch',
        portsOverride: [
          {
            id: 'out',
            name: width > 1 ? `out[${width - 1}:0]` : 'out',
            direction: 'output',
            width,
            type: isClk ? 'clock' : width > 1 ? 'bus' : 'bit',
          },
        ],
        x,
        y,
        parameterValues: {
          SIGNAL: sigList[0],
          SIGNALS: sigList.join(','),
          PIN: primaryPin,
          CLOCK: isClk,
        },
      });
      nodePortAliases.set(b.id, { out: 'out', out0: 'out' });
      continue;
    }

    // 2. Physical Output Block (e.g. LED)
    if (b.type === 'basic.output') {
      const pinEntries = b.data?.pins && b.data.pins.length > 0 ? b.data.pins : [{ name: b.data?.name || 'led', value: '' }];
      const width = pinEntries.length;
      const baseSig = b.data?.name || 'out';
      const sigList: string[] = [];

      pinEntries.forEach((pe, idx) => {
        const desiredSig = width > 1 ? `${baseSig}_${idx}` : baseSig;
        const sigName = allocSignalName(desiredSig, 'out');
        const physPin = allocPhysicalPin(pe.value, 'OUTPUT', false, sigName);
        sigList.push(sigName);
        const hubMatch = j1PinSet.has(physPin.toUpperCase());
        const isLed1 = physPin.toUpperCase() === board.led1Pin.toUpperCase();
        pins.push({
          id: `pin_${b.id}_${idx}`,
          signalName: sigName,
          physicalPin: physPin,
          ioStandard: 'LVCMOS33',
          direction: 'OUTPUT',
          pullMode: 'NONE',
          bufferType: hubMatch ? 'Buffered (74HC245)' : isLed1 ? 'Direct (DATA_LED-)' : 'Direct (Output)',
          connector: hubMatch ? 'HUB75 J1' : isLed1 ? 'LED1' : 'GPIO',
          isHub75: hubMatch,
        });
      });

      const primaryPin = pins[pins.length - sigList.length]?.physicalPin || board.led1Pin;
      const firstPinName = (pinEntries[0]?.name || '').trim();
      const displayOutName =
        firstPinName && firstPinName.toUpperCase() !== 'NULL' ? firstPinName : b.data?.name || sigList[0];
      nodes.push({
        id: b.id,
        blockId: 'ice_output_pin',
        instanceName: sigList[0],
        titleOverride: `OUT: ${displayOutName} [${primaryPin}]`,
        colorThemeOverride: 'teal',
        symbolKeyOverride: 'serial_led',
        portsOverride: [
          {
            id: 'in',
            name: width > 1 ? `in[${width - 1}:0]` : 'in',
            direction: 'input',
            width,
            type: width > 1 ? 'bus' : 'bit',
          },
        ],
        x,
        y,
        parameterValues: {
          SIGNAL: sigList[0],
          SIGNALS: sigList.join(','),
          PIN: primaryPin,
        },
      });
      nodePortAliases.set(b.id, { in: 'in', in0: 'in' });
      continue;
    }

    // 3. Constant / Parameter Block
    if (b.type === 'basic.constant' || b.type === 'basic.memory') {
      const val = String(b.data?.value ?? b.data?.list ?? '0').trim() || '0';
      const instName = allocSignalName(b.data?.name || `const_${val}`, 'const');
      nodes.push({
        id: b.id,
        blockId: 'ice_constant',
        instanceName: instName,
        titleOverride: `CONST: ${b.data?.name ? `${b.data.name} = ` : ''}${val}`,
        colorThemeOverride: 'gold',
        symbolKeyOverride: 'bit_const',
        portsOverride: [{ id: 'constant-out', name: val, direction: 'output', width: 32, type: 'bus' }],
        x,
        y,
        parameterValues: { VALUE: val },
      });
      nodePortAliases.set(b.id, { 'constant-out': 'constant-out', 'memory-out': 'constant-out', out: 'constant-out' });
      continue;
    }

    // 4. Inline Verilog `basic.code` Block
    if (b.type === 'basic.code') {
      const rawTitle = b.data?.name || `ice_code_${nodes.length + 1}`;
      let modName = sanitizeVerilogIdentifier(rawTitle.toLowerCase(), 'ice_code');
      while (usedModuleNames.has(modName)) modName = `${modName}_m`;
      usedModuleNames.add(modName);

      const inPorts = (b.data?.ports?.in || []).map((p) => {
        const w = parseIcePortWidth(p);
        const id = sanitizeVerilogIdentifier(p.name, 'in');
        return { id, width: w, isClock: inferIcePortType(id, w) === 'clock' };
      });
      const outPorts = (b.data?.ports?.out || []).map((p) => ({
        id: sanitizeVerilogIdentifier(p.name, 'out'),
        width: parseIcePortWidth(p),
      }));
      const paramList = (b.data?.params || []).map((p) => ({
        name: sanitizeVerilogIdentifier(p.name, 'P'),
        defaultVal: '0',
      }));

      const verilog = wrapIceCodeAsVerilogModule(modName, b.data?.code || '', inPorts, outPorts, paramList);
      const parsedMod = parseVerilogModule(verilog);
      const aliases: Record<string, string> = {};
      for (const p of parsedMod.ports) aliases[p.id] = p.id;
      for (const p of parsedMod.parameters) aliases[p.name] = p.name;

      const paramDefaults: Record<string, string | number | boolean> = {};
      for (const p of parsedMod.parameters) paramDefaults[p.name] = p.defaultValue;

      nodes.push({
        id: b.id,
        blockId: 'ice_module',
        instanceName: allocSignalName(b.data?.name || modName, 'u'),
        titleOverride: rawTitle,
        colorThemeOverride: 'orange',
        symbolKeyOverride: 'code_block',
        portsOverride: parsedMod.ports,
        x,
        y,
        parameterValues: paramDefaults,
        customVerilog: verilog,
      });
      nodePortAliases.set(b.id, aliases);
      nodeParamNames.set(b.id, new Set(parsedMod.parameters.map((p) => p.name)));
      continue;
    }

    // 5. Icestudio Dependency Block (DFF, Not, Heartbeat, Gates, etc.)
    const dep = deps[b.type];
    if (dep) {
      const compiled = compileDependencyToVerilog(b.type, dep, deps, usedModuleNames, 0, compiledDepCache);
      const title = dep.package?.name || b.data?.name || b.type;
      const paramDefaults: Record<string, string | number | boolean> = {};
      for (const p of compiled.parameters) paramDefaults[p.name] = p.defaultValue;

      const visual = classifyIceBlockVisual(title, b.type);

      nodes.push({
        id: b.id,
        blockId: 'ice_module',
        instanceName: allocSignalName(b.data?.name || title, 'u'),
        titleOverride: title,
        colorThemeOverride: visual.colorTheme,
        symbolKeyOverride: visual.symbolKey,
        portsOverride: [...compiled.ports],
        x,
        y,
        parameterValues: paramDefaults,
        customVerilog: compiled.verilogCode,
      });
      nodePortAliases.set(b.id, compiled.portAliasMap);
      nodeParamNames.set(b.id, new Set(compiled.parameters.map((p) => p.name)));
      continue;
    }

    // 6. Unknown external block missing from dependencies
    warnings.push(`Block '${b.type}' (${b.id}) has no definition inside .ice dependencies; emitted stub module.`);
    nodes.push({
      id: b.id,
      blockId: 'ice_module',
      instanceName: allocSignalName(b.data?.name || b.type, 'ext'),
      titleOverride: b.data?.name || b.type,
      colorThemeOverride: 'brown',
      symbolKeyOverride: 'chip_logic',
      portsOverride: [
        { id: 'in', name: 'in', direction: 'input', width: 1, type: 'bit' },
        { id: 'out', name: 'out', direction: 'output', width: 1, type: 'bit' },
      ],
      x,
      y,
      parameterValues: {},
      customVerilog: `module ${sanitizeVerilogIdentifier(b.type, 'stub')} (\n  input  wire in,\n  output wire out\n);\n  assign out = in;\nendmodule`,
    });
    nodePortAliases.set(b.id, { in: 'in', out: 'out' });
  }

  // Spread any nodes that overlap due to tight Icestudio bounding boxes
  spreadOverlappingNodes(nodes);

  // Convert real resolved wires (including resolved inputLabel/outputLabel tunnels)
  const wires: CanvasWire[] = [];
  const wireSeen = new Set<string>();

  resolvedIceWires.forEach((w, idx) => {
    const srcNode = nodes.find((n) => n.id === w.source.block);
    const tgtNode = nodes.find((n) => n.id === w.target.block);
    if (!srcNode || !tgtNode) return;

    const srcAliases = nodePortAliases.get(srcNode.id) || {};
    const tgtAliases = nodePortAliases.get(tgtNode.id) || {};
    const mappedSrc = srcAliases[w.source.port] || sanitizeVerilogIdentifier(w.source.port, 'out');
    const mappedTgt = tgtAliases[w.target.port] || sanitizeVerilogIdentifier(w.target.port, 'in');

    // If the wire targets a parameter (e.g. CONST 500 -> Heartbeat 'ms'), expose it as a left-side input pin
    // on the target block so canvas wiring renders cleanly and binds #(.ms(500)) in generated Verilog.
    const tgtParams = nodeParamNames.get(tgtNode.id);
    if (tgtParams?.has(mappedTgt)) {
      const curPorts = tgtNode.portsOverride || [];
      if (!curPorts.some((p) => p.id === mappedTgt)) {
        curPorts.push({
          id: mappedTgt,
          name: `${mappedTgt} (param)`,
          direction: 'input',
          width: 32,
          type: 'bus',
        });
        tgtNode.portsOverride = curPorts;
      }
      if (srcNode.blockId === 'ice_constant') {
        const constVal = srcNode.parameterValues?.VALUE;
        if (constVal !== undefined) {
          tgtNode.parameterValues = {
            ...tgtNode.parameterValues,
            [mappedTgt]: /^\d+$/.test(String(constVal)) ? Number(constVal) : constVal,
          };
        }
      }
    }

    const dedupeKey = `${srcNode.id}:${mappedSrc}->${tgtNode.id}:${mappedTgt}`;
    if (wireSeen.has(dedupeKey)) return;
    wireSeen.add(dedupeKey);

    wires.push({
      id: `iw_${idx}`,
      sourceNodeId: srcNode.id,
      sourcePortId: mappedSrc,
      targetNodeId: tgtNode.id,
      targetPortId: mappedTgt,
    });
  });

  // Align constants directly left of target (0-bend wire) and keep output pins clear of driver right edge
  for (const w of wires) {
    const src = nodes.find((n) => n.id === w.sourceNodeId);
    const tgt = nodes.find((n) => n.id === w.targetNodeId);
    if (!src || !tgt) continue;
    if (src.blockId === 'ice_constant') {
      if (tgt.x < src.x + SCHEMATIC_COL_STEP) {
        tgt.x = snapToGrid(src.x + SCHEMATIC_COL_STEP);
      }
      src.y = tgt.y;
    } else if (tgt.blockId === 'ice_output_pin' && tgt.x < src.x + SCHEMATIC_COL_STEP) {
      tgt.x = snapToGrid(src.x + SCHEMATIC_COL_STEP);
    }
  }
  spreadOverlappingNodes(nodes.filter((n) => n.blockId !== 'basic_info'));

  // Detect Icestudio implicit global clock pins (clock ports that were left unwired in .ice)
  const unwiredClockTargets: Array<{ nodeId: string; portId: string }> = [];
  for (const node of nodes) {
    if (
      node.blockId === 'basic_info' ||
      node.blockId === 'ice_input_pin' ||
      node.blockId === 'ice_output_pin' ||
      node.blockId === 'ice_constant'
    ) continue;
    const ports = node.portsOverride || [];
    for (const p of ports) {
      if (p.direction === 'input' && p.type === 'clock') {
        const alreadyWired = wires.some((w) => w.targetNodeId === node.id && w.targetPortId === p.id);
        if (!alreadyWired) {
          unwiredClockTargets.push({ nodeId: node.id, portId: p.id });
        }
      }
    }
  }

  const targetFreq = opts.clockMode === 'pll_100m' ? 100.0 : opts.clockMode === 'pll_50m' ? 50.0 : 25.0;
  let pllInjected = false;

  if (unwiredClockTargets.length > 0 || opts.clockMode !== 'direct_25m') {
    let clkSourceNode = nodes.find(
      (n) => n.blockId === 'ice_input_pin' && Boolean(n.parameterValues?.CLOCK)
    );
    if (!clkSourceNode && unwiredClockTargets.length > 0) {
      const clkSig = allocSignalName('clk_25m', 'clk');
      const clkPin = allocPhysicalPin(board.oscPin, 'INPUT', true, clkSig);
      pins.unshift({
        id: `pin_sysclk`,
        signalName: clkSig,
        physicalPin: clkPin,
        ioStandard: 'LVCMOS33',
        direction: 'INPUT',
        pullMode: 'NONE',
        bufferType: 'Direct (25MHz OSC)',
        connector: 'OSC',
      });
      // Shift existing schematic nodes right so the implicit clock block sits cleanly in column 0
      const shiftX = opts.clockMode !== 'direct_25m' ? SCHEMATIC_COL_STEP * 2 : SCHEMATIC_COL_STEP;
      for (const existing of nodes) existing.x = snapToGrid(existing.x + shiftX);
      // Align clock vertically with the median Y of its consumer blocks for shortest routing runs
      const consumerYs = unwiredClockTargets
        .map((t) => nodes.find((n) => n.id === t.nodeId)?.y)
        .filter((v): v is number => typeof v === 'number')
        .sort((a, b) => a - b);
      const clkY =
        consumerYs.length > 0
          ? snapToGrid(consumerYs[Math.floor(consumerYs.length / 2)])
          : snapToGrid(nodes[0]?.y || 200);
      clkSourceNode = {
        id: 'ice-sys-clk',
        blockId: 'ice_input_pin',
        instanceName: clkSig,
        titleOverride: `CLK: ${clkSig} [${clkPin}]`,
        colorThemeOverride: 'teal',
        symbolKeyOverride: 'sine_pll',
        portsOverride: [{ id: 'out', name: 'out', direction: 'output', width: 1, type: 'clock' }],
        x: 40,
        y: clkY,
        parameterValues: { SIGNAL: clkSig, SIGNALS: clkSig, PIN: clkPin, CLOCK: true },
      };
      nodes.unshift(clkSourceNode);
    }

    if (clkSourceNode && opts.clockMode !== 'direct_25m') {
      // Only add ecppll if user explicitly selected 50 MHz or 100 MHz PLL mode
      const pllNode: CanvasNode = {
        id: 'ice-sys-pll',
        blockId: 'ecppll',
        instanceName: 'sys_clk_pll',
        x: snapToGrid(clkSourceNode.x + SCHEMATIC_COL_STEP),
        y: snapToGrid(clkSourceNode.y),
        parameterValues: {
          CLKI_DIV: 1,
          CLKFB_DIV: 24,
          CLKOP_DIV: opts.clockMode === 'pll_100m' ? 6 : 12,
        },
      };
      nodes.push(pllNode);
      pllInjected = true;
      wires.push({
        id: `iw_clk_pll`,
        sourceNodeId: clkSourceNode.id,
        sourcePortId: 'out',
        targetNodeId: pllNode.id,
        targetPortId: 'clki',
      });
      unwiredClockTargets.forEach((tgt, idx) => {
        wires.push({
          id: `iw_sysclk_${idx}`,
          sourceNodeId: pllNode.id,
          sourcePortId: 'clkop',
          targetNodeId: tgt.nodeId,
          targetPortId: tgt.portId,
        });
      });
    } else if (clkSourceNode) {
      unwiredClockTargets.forEach((tgt, idx) => {
        wires.push({
          id: `iw_sysclk_${idx}`,
          sourceNodeId: clkSourceNode!.id,
          sourcePortId: 'out',
          targetNodeId: tgt.nodeId,
          targetPortId: tgt.portId,
        });
      });
    }
  }

  // Run topology-aware compact schematic refiner once ALL nodes, parameter ports, and implicit clock/PLL wires exist
  refineImportedIceLayout(nodes, wires);

  // Optional HUB75 buffer LPF reservation (only if explicitly toggled by user)
  if (opts.autoLpfHub75) {
    const defaultPins = getDefaultPinsForRevision(opts.targetRevision).filter((p) => p.isHub75);
    for (const hp of defaultPins) {
      if (!usedPins.has(hp.physicalPin) && !usedSignals.has(hp.signalName)) {
        usedPins.add(hp.physicalPin);
        usedSignals.add(hp.signalName);
        pins.push(hp);
      }
    }
  }

  // Emit helpful migration notes for auto-converted iCE40 primitives and 12 MHz clock constants
  let convertedIce40Count = 0;
  for (const node of nodes) {
    if (node.customVerilog && node.customVerilog.includes('[ECP5 Auto-Port] Converted iCE40')) {
      convertedIce40Count++;
    }
    if (!isColorlightSource && node.parameterValues?.F !== undefined) {
      const fNum = Number(String(node.parameterValues.F).replace(/_/g, ''));
      if (fNum === 12000000) {
        warnings.push(
          `Block '${node.instanceName}' uses iCE40 clock parameter F=12000000 (12 MHz). Update F to ${Math.round(targetFreq * 1_000_000)} in the Inspector so timer periods match Colorlight ${targetFreq} MHz.`
        );
      }
    }
  }
  if (convertedIce40Count > 0) {
    warnings.push(
      `Auto-converted iCE40-only primitive(s) (e.g. SB_IO/SB_GB) in ${convertedIce40Count} block(s) to ECP5-synthesizable RTL; configure input pull-ups via LPF PULLMODE=UP.`
    );
  }

  const project: FpgaProject = {
    id: `ice_${Date.now()}`,
    name: summary.filename,
    filename: summary.filename,
    description:
      json.package?.description ||
      summary.infoNotes[0] ||
      `Imported 1:1 from ${summary.sourceBoard} (${nodes.length} blocks, ${wires.length} wires)`,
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

  return {
    project,
    importedNodeCount: nodes.length,
    resolvedTunnels: tunnelNames,
    implicitClockTargets: unwiredClockTargets.length,
    pllInjected,
    preservedPins,
    remappedPins,
    warnings,
  };
}

export function migrateIceToEcp5Project(summary: ParsedIceSummary, opts: IceMigrationOptions): FpgaProject {
  return migrateIceWithReportSafe(summary, opts);
}

function migrateIceWithReportSafe(summary: ParsedIceSummary, opts: IceMigrationOptions): FpgaProject {
  return migrateIceToEcp5WithReport(summary, opts).project;
}
