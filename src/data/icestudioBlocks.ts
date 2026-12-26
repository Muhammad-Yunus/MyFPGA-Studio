import { IpBlockDefinition } from '../types/fpga';

/**
 * Essential & Core Icestudio (FPGAwars / Collection-Jedi) IP Block Library.
 * Verified ports, parameters, bus widths, and synthesizable Verilog-2001 implementations
 * compatible with Lattice ECP5 (Colorlight 5A-75E @ 25 MHz / PLL clocks) and Yosys + nextpnr-ecp5.
 */
export const ICESTUDIO_COLLECTION_BLOCKS: IpBlockDefinition[] = [
  // =========================================================================
  // 1. BASIC BLOCKS (collection: 'basic')
  // =========================================================================
  {
    id: 'basic_memory',
    name: 'basic_memory',
    title: 'Memory (ROM Table)',
    subtitle: 'Icestudio Basic · Parameterized Lookup Memory',
    category: 'memory',
    collection: 'basic',
    colorTheme: 'gold',
    symbolKey: 'rom_table',
    description: 'Combinational lookup table / ROM matching Icestudio basic.memory with hex initialization.',
    ports: [
      { id: 'addr', name: 'addr[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'data', name: 'data[7:0]', direction: 'output', width: 8, type: 'bus' },
    ],
    parameters: [
      {
        name: 'AW',
        type: 'number',
        defaultValue: 8,
        description: 'Address width (bits)',
        options: ['4', '5', '6', '7', '8', '9', '10', '11', '12'],
        optionLabels: {
          '4': '4 bits (16 entries)',
          '6': '6 bits (64 entries)',
          '8': '8 bits (256 entries · Default)',
          '10': '10 bits (1024 entries)',
          '12': '12 bits (4096 entries)',
        },
      },
      {
        name: 'DW',
        type: 'number',
        defaultValue: 8,
        description: 'Data word width (bits)',
        options: ['1', '4', '8', '16', '32'],
        optionLabels: {
          '8': '8 bits (Byte · Default)',
          '16': '16 bits (Half-word)',
          '32': '32 bits (Word)',
        },
      },
      { name: 'INIT_FILE', type: 'memfile', defaultValue: '', description: 'Optional .hex/.mem initialization file' },
    ],
    resources: { luts: 16, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module basic_memory #(
  parameter integer AW = 8,
  parameter integer DW = 8,
  parameter INIT_FILE = ""
) (
  input  wire [AW-1:0] addr,
  output reg  [DW-1:0] data
);
  localparam integer DEPTH = (1 << AW);
  reg [DW-1:0] mem [0:DEPTH-1];
  integer idx;
  initial begin
    for (idx = 0; idx < DEPTH; idx = idx + 1) begin
      mem[idx] = {DW{1'b0}};
    end
    if (INIT_FILE != "") begin
      $readmemh(INIT_FILE, mem);
    end
  end
  always @(*) begin
    data = mem[addr];
  end
endmodule`,
  },
  {
    id: 'basic_code',
    name: 'basic_code',
    title: 'Code (Custom RTL)',
    subtitle: 'Icestudio Basic · Inline Verilog Module',
    category: 'display-io',
    collection: 'basic',
    colorTheme: 'orange',
    symbolKey: 'code_block',
    description: 'Editable Verilog-2001 code block equivalent to Icestudio basic.code.',
    ports: [
      { id: 'in', name: 'in', direction: 'input', width: 1, type: 'bit' },
      { id: 'out', name: 'out', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module basic_code (
  input  wire in,
  output wire out
);
  // Edit RTL behavior inside Block Inspector
  assign out = in;
endmodule`,
  },
  {
    id: 'basic_info',
    name: 'basic_info',
    title: 'Information Note',
    subtitle: 'Icestudio Basic · Schematic Annotation',
    category: 'debug',
    collection: 'basic',
    colorTheme: 'gold',
    symbolKey: 'info_note',
    description: 'Non-synthesizable schematic documentation block equivalent to Icestudio basic.info.',
    ports: [],
    parameters: [
      { name: 'INFO', type: 'string', defaultValue: 'Design specification / notes', description: 'Schematic annotation text' },
    ],
    resources: { luts: 0, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: '// Schematic documentation block (non-synthesizable annotation)',
  },

  // =========================================================================
  // 2. DEFAULT COLLECTION (collection: 'collection-default')
  // =========================================================================
  {
    id: 'ice_bit_0',
    name: 'ice_bit_0',
    title: '0 (Bit Low)',
    subtitle: 'Default · Constant Logic 0',
    category: 'board-io',
    collection: 'collection-default',
    colorTheme: 'gold',
    symbolKey: 'bit_const',
    description: 'Constant logic low (1\'b0) driver from Icestudio collection-default/Bit/0.',
    ports: [{ id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' }],
    parameters: [],
    resources: { luts: 0, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_bit_0 (
  output wire q
);
  assign q = 1'b0;
endmodule`,
  },
  {
    id: 'ice_bit_1',
    name: 'ice_bit_1',
    title: '1 (Bit High)',
    subtitle: 'Default · Constant Logic 1',
    category: 'board-io',
    collection: 'collection-default',
    colorTheme: 'gold',
    symbolKey: 'bit_const',
    description: 'Constant logic high (1\'b1) driver from Icestudio collection-default/Bit/1.',
    ports: [{ id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' }],
    parameters: [],
    resources: { luts: 0, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_bit_1 (
  output wire q
);
  assign q = 1'b1;
endmodule`,
  },
  {
    id: 'ice_mux_2_1',
    name: 'ice_mux_2_1',
    title: 'Mux 2-1',
    subtitle: 'Default · 2-to-1 Multiplexer',
    category: 'dsp',
    collection: 'collection-default',
    colorTheme: 'orange',
    symbolKey: 'mux_2_1',
    description: 'Single-bit 2-to-1 multiplexer from collection-default (o = sel ? i1 : i0).',
    ports: [
      { id: 'i1', name: 'i1', direction: 'input', width: 1, type: 'bit' },
      { id: 'i0', name: 'i0', direction: 'input', width: 1, type: 'bit' },
      { id: 'sel', name: 'sel', direction: 'input', width: 1, type: 'bit' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_mux_2_1 (
  input  wire i1,
  input  wire i0,
  input  wire sel,
  output wire o
);
  assign o = sel ? i1 : i0;
endmodule`,
  },
  {
    id: 'ice_gate_and',
    name: 'ice_gate_and',
    title: 'AND',
    subtitle: 'Default · 2-Input AND Gate',
    category: 'dsp',
    collection: 'collection-default',
    colorTheme: 'orange',
    symbolKey: 'gate_and',
    description: '2-input combinational AND gate from collection-default (c = a & b).',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'c', name: 'c', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_gate_and (
  input  wire a,
  input  wire b,
  output wire c
);
  assign c = a & b;
endmodule`,
  },
  {
    id: 'ice_gate_nand',
    name: 'ice_gate_nand',
    title: 'NAND',
    subtitle: 'Default · 2-Input NAND Gate',
    category: 'dsp',
    collection: 'collection-default',
    colorTheme: 'orange',
    symbolKey: 'gate_and',
    description: '2-input combinational NAND gate from collection-default (o = ~(a & b)).',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_gate_nand (
  input  wire a,
  input  wire b,
  output wire o
);
  assign o = ~(a & b);
endmodule`,
  },
  {
    id: 'ice_gate_nor',
    name: 'ice_gate_nor',
    title: 'NOR',
    subtitle: 'Default · 2-Input NOR Gate',
    category: 'dsp',
    collection: 'collection-default',
    colorTheme: 'orange',
    symbolKey: 'gate_or',
    description: '2-input combinational NOR gate from collection-default (o = ~(a | b)).',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_gate_nor (
  input  wire a,
  input  wire b,
  output wire o
);
  assign o = ~(a | b);
endmodule`,
  },
  {
    id: 'ice_gate_not',
    name: 'ice_gate_not',
    title: 'NOT',
    subtitle: 'Default · Single-Bit Inverter',
    category: 'dsp',
    collection: 'collection-default',
    colorTheme: 'orange',
    symbolKey: 'gate_not',
    description: 'Combinational inverter from collection-default (q = ~a).',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_gate_not (
  input  wire a,
  output wire q
);
  assign q = ~a;
endmodule`,
  },
  {
    id: 'ice_gate_or',
    name: 'ice_gate_or',
    title: 'OR',
    subtitle: 'Default · 2-Input OR Gate',
    category: 'dsp',
    collection: 'collection-default',
    colorTheme: 'orange',
    symbolKey: 'gate_or',
    description: '2-input combinational OR gate from collection-default (c = a | b).',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'c', name: 'c', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_gate_or (
  input  wire a,
  input  wire b,
  output wire c
);
  assign c = a | b;
endmodule`,
  },
  {
    id: 'ice_gate_xnor',
    name: 'ice_gate_xnor',
    title: 'XNOR',
    subtitle: 'Default · 2-Input XNOR Gate',
    category: 'dsp',
    collection: 'collection-default',
    colorTheme: 'orange',
    symbolKey: 'gate_xor',
    description: '2-input combinational XNOR gate from collection-default (c = ~(a ^ b)).',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'c', name: 'c', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_gate_xnor (
  input  wire a,
  input  wire b,
  output wire c
);
  assign c = ~(a ^ b);
endmodule`,
  },
  {
    id: 'ice_gate_xor',
    name: 'ice_gate_xor',
    title: 'XOR',
    subtitle: 'Default · 2-Input XOR Gate',
    category: 'dsp',
    collection: 'collection-default',
    colorTheme: 'orange',
    symbolKey: 'gate_xor',
    description: '2-input combinational XOR gate from collection-default (c = a ^ b).',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'c', name: 'c', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_gate_xor (
  input  wire a,
  input  wire b,
  output wire c
);
  assign c = a ^ b;
endmodule`,
  },
  {
    id: 'ice_debouncer',
    name: 'ice_debouncer',
    title: 'Debouncer',
    subtitle: 'Default · Mechanical Switch Filter',
    category: 'display-io',
    collection: 'collection-default',
    colorTheme: 'teal',
    symbolKey: 'pullup_switch',
    description: '2-stage synchronizer and dwell counter filtering mechanical button bounce.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'in', name: 'in', direction: 'input', width: 1, type: 'bit' },
      { id: 'out', name: 'out', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [
      {
        name: 'CNT_BITS',
        type: 'number',
        defaultValue: 18,
        description: 'Debounce counter bits (18 ~ 10.5ms @ 25MHz)',
        options: ['12', '14', '16', '17', '18', '19', '20', '21', '22'],
        optionLabels: {
          '16': '16 bits (~2.6 ms @ 25 MHz)',
          '17': '17 bits (~5.2 ms @ 25 MHz)',
          '18': '18 bits (~10.5 ms @ 25 MHz · Default)',
          '19': '19 bits (~21.0 ms @ 25 MHz)',
          '20': '20 bits (~41.9 ms @ 25 MHz)',
          '21': '21 bits (~83.9 ms @ 25 MHz)',
          '22': '22 bits (~167.8 ms @ 25 MHz)',
        },
      },
    ],
    resources: { luts: 28, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_debouncer #(
  parameter integer CNT_BITS = 18
) (
  input  wire clk,
  input  wire in,
  output reg  out = 1'b0
);
  reg sync_0 = 1'b0;
  reg sync_1 = 1'b0;
  reg [CNT_BITS-1:0] cnt = {CNT_BITS{1'b0}};
  always @(posedge clk) begin
    sync_0 <= in;
    sync_1 <= sync_0;
    if (sync_1 == out) begin
      cnt <= {CNT_BITS{1'b0}};
    end else begin
      cnt <= cnt + 1'b1;
      if (&cnt) begin
        out <= sync_1;
      end
    end
  end
endmodule`,
  },
  {
    id: 'ice_flip_flop_d',
    name: 'ice_flip_flop_d',
    title: 'Flip-flop-D',
    subtitle: 'Default · Synchronous D Flip-Flop',
    category: 'clock-system',
    collection: 'collection-default',
    colorTheme: 'orange',
    symbolKey: 'ff_block',
    description: 'Rising-edge D flip-flop with configurable initial state INI from collection-default.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'd', name: 'd', direction: 'input', width: 1, type: 'bit' },
      { id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INI', type: 'boolean', defaultValue: false, description: 'Initial power-on state (0 or 1)' }],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_flip_flop_d #(
  parameter [0:0] INI = 1'b0
) (
  input  wire clk,
  input  wire d,
  output reg  q = INI
);
  always @(posedge clk) begin
    q <= d;
  end
endmodule`,
  },
  {
    id: 'ice_flip_flop_t',
    name: 'ice_flip_flop_t',
    title: 'Flip-flop-T',
    subtitle: 'Default · Free-Running Toggle Flip-Flop',
    category: 'clock-system',
    collection: 'collection-default',
    colorTheme: 'orange',
    symbolKey: 'ff_block',
    description: 'Toggle flip-flop inverting output q on each rising clock edge (matches collection-default).',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INI', type: 'boolean', defaultValue: false, description: 'Initial power-on state (0 or 1)' }],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_flip_flop_t #(
  parameter [0:0] INI = 1'b0
) (
  input  wire clk,
  output reg  q = INI
);
  always @(posedge clk) begin
    q <= ~q;
  end
endmodule`,
  },
  {
    id: 'ice_prescaler22',
    name: 'ice_prescaler22',
    title: 'Prescaler22',
    subtitle: 'Default · 22-Bit Clock Divider',
    category: 'clock-system',
    collection: 'collection-default',
    colorTheme: 'gold',
    symbolKey: 'clk_div',
    description: 'Fixed 22-bit binary clock prescaler (~5.96 Hz at 25 MHz) from collection-default.',
    ports: [
      { id: 'clk_in', name: 'clk_in', direction: 'input', width: 1, type: 'clock' },
      { id: 'clk_out', name: 'clk_out', direction: 'output', width: 1, type: 'clock' },
    ],
    parameters: [],
    resources: { luts: 22, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_prescaler22 (
  input  wire clk_in,
  output wire clk_out
);
  reg [21:0] divcounter = 22'd0;
  always @(posedge clk_in) begin
    divcounter <= divcounter + 1'b1;
  end
  assign clk_out = divcounter[21];
endmodule`,
  },
  {
    id: 'ice_prescalern',
    name: 'ice_prescalern',
    title: 'PrescalerN',
    subtitle: 'Default · Parameterized N-Bit Prescaler',
    category: 'clock-system',
    collection: 'collection-default',
    colorTheme: 'gold',
    symbolKey: 'clk_div',
    description: 'Configurable N-bit binary clock prescaler from collection-default.',
    ports: [
      { id: 'clk_in', name: 'clk_in', direction: 'input', width: 1, type: 'clock' },
      { id: 'clk_out', name: 'clk_out', direction: 'output', width: 1, type: 'clock' },
    ],
    parameters: [
      {
        name: 'N',
        type: 'number',
        defaultValue: 22,
        description: 'Prescaler counter width (bits)',
        options: ['1', '2', '4', '8', '12', '16', '18', '20', '21', '22', '23', '24', '25', '26', '28', '30', '32'],
        optionLabels: {
          '16': '16 bits (~381 Hz · 2.6 ms @ 25 MHz)',
          '18': '18 bits (~95.4 Hz · 10.5 ms @ 25 MHz)',
          '20': '20 bits (~23.8 Hz · 41.9 ms @ 25 MHz)',
          '21': '21 bits (~11.9 Hz · 83.9 ms @ 25 MHz)',
          '22': '22 bits (~5.96 Hz · 167.8 ms @ 25 MHz · Default)',
          '23': '23 bits (~2.98 Hz · 335.5 ms @ 25 MHz)',
          '24': '24 bits (~1.49 Hz · 671.1 ms @ 25 MHz)',
          '25': '25 bits (~0.75 Hz · 1.34 s @ 25 MHz)',
          '26': '26 bits (~0.37 Hz · 2.68 s @ 25 MHz)',
          '28': '28 bits (~0.09 Hz · 10.7 s @ 25 MHz)',
        },
      },
    ],
    resources: { luts: 22, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_prescalern #(
  parameter integer N = 22
) (
  input  wire clk_in,
  output wire clk_out
);
  reg [N-1:0] divcounter = {N{1'b0}};
  always @(posedge clk_in) begin
    divcounter <= divcounter + 1'b1;
  end
  assign clk_out = divcounter[N-1];
endmodule`,
  },
  {
    id: 'ice_pull_up_ecp5',
    name: 'ice_pull_up_ecp5',
    title: 'Pull-up-ecp5',
    subtitle: 'Default · Lattice ECP5 IBPU Pull-Up',
    category: 'board-io',
    collection: 'collection-default',
    colorTheme: 'teal',
    symbolKey: 'pullup_switch',
    description: 'Lattice ECP5 TRELLIS_IO input primitive with internal PULLMODE="UP" attribute.',
    ports: [
      { id: 'i', name: 'i', direction: 'inout', width: 1, type: 'bit' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_pull_up_ecp5 (
  inout  wire i,
  output wire o
);
  wire din;
  assign o = din;
  (* PULLMODE="UP" *)
  TRELLIS_IO #(
    .DIR("INPUT")
  ) u_ibpu (
    .B(i),
    .O(din)
  );
endmodule`,
  },
  {
    id: 'ice_pull_up_ice40',
    name: 'ice_pull_up_ice40',
    title: 'Pull-up-ice40',
    subtitle: 'Default · Cross-Arch Pull-Up Input',
    category: 'board-io',
    collection: 'collection-default',
    colorTheme: 'teal',
    symbolKey: 'pullup_switch',
    description: 'Icestudio iCE40 SB_IO pull-up block with automatic ECP5 TRELLIS_IO mapping.',
    ports: [
      { id: 'i', name: 'i', direction: 'inout', width: 1, type: 'bit' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'ON', type: 'boolean', defaultValue: true, description: 'Enable internal pull-up resistor' }],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_pull_up_ice40 #(
  parameter [0:0] ON = 1'b1
) (
  inout  wire i,
  output wire o
);
\`ifdef __ICESTORM__
  SB_IO #(
    .PIN_TYPE(6'b1010_01),
    .PULLUP(ON)
  ) u_sb_pullup (
    .PACKAGE_PIN(i),
    .D_IN_0(o),
    .OUTPUT_ENABLE(1'b0),
    .D_OUT_0(1'b0)
  );
\`else
  (* PULLMODE="UP" *)
  TRELLIS_IO #(
    .DIR("INPUT")
  ) u_ecp5_pullup (
    .B(i),
    .O(o)
  );
\`endif
endmodule`,
  },
  {
    id: 'ice_tri_state',
    name: 'ice_tri_state',
    title: 'Tri-state',
    subtitle: 'Default · Bidirectional High-Z Buffer',
    category: 'board-io',
    collection: 'collection-default',
    colorTheme: 'teal',
    symbolKey: 'tristate_buf',
    description: 'Bidirectional tri-state I/O buffer from collection-default (oe=1 drives dout, oe=0 reads din).',
    ports: [
      { id: 'pin', name: 'pin', direction: 'inout', width: 1, type: 'bit' },
      { id: 'oe', name: 'oe', direction: 'input', width: 1, type: 'bit' },
      { id: 'dout', name: 'dout', direction: 'input', width: 1, type: 'bit' },
      { id: 'din', name: 'din', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_tri_state (
  inout  wire pin,
  input  wire oe,
  input  wire dout,
  output wire din
);
  assign din = oe ? 1'b0 : pin;
  assign pin = oe ? dout : 1'bZ;
endmodule`,
  },

  // =========================================================================
  // 3. ICEGATES COLLECTION (collection: 'iceGates')
  // =========================================================================
  {
    id: 'icegates_and2',
    name: 'icegates_and2',
    title: 'And2',
    subtitle: 'iceGates · 2-Input AND Gate',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_and',
    description: '2-input AND gate from FPGAwars/iceGates.',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'c', name: 'c', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_and2 (input wire a, input wire b, output wire c);
  assign c = a & b;
endmodule`,
  },
  {
    id: 'icegates_and3',
    name: 'icegates_and3',
    title: 'And3',
    subtitle: 'iceGates · 3-Input AND Gate',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_and',
    description: '3-input AND gate from FPGAwars/iceGates.',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'c', name: 'c', direction: 'input', width: 1, type: 'bit' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_and3 (input wire a, input wire b, input wire c, output wire o);
  assign o = a & b & c;
endmodule`,
  },
  {
    id: 'icegates_and4',
    name: 'icegates_and4',
    title: 'And4',
    subtitle: 'iceGates · 4-Input AND Gate',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_and',
    description: '4-input AND gate from FPGAwars/iceGates.',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'c', name: 'c', direction: 'input', width: 1, type: 'bit' },
      { id: 'd', name: 'd', direction: 'input', width: 1, type: 'bit' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_and4 (input wire a, input wire b, input wire c, input wire d, output wire o);
  assign o = a & b & c & d;
endmodule`,
  },
  {
    id: 'icegates_and5',
    name: 'icegates_and5',
    title: 'And5',
    subtitle: 'iceGates · 5-Input AND Gate',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_and',
    description: '5-input AND gate from FPGAwars/iceGates.',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'c', name: 'c', direction: 'input', width: 1, type: 'bit' },
      { id: 'd', name: 'd', direction: 'input', width: 1, type: 'bit' },
      { id: 'e', name: 'e', direction: 'input', width: 1, type: 'bit' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 2, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_and5 (input wire a, input wire b, input wire c, input wire d, input wire e, output wire o);
  assign o = a & b & c & d & e;
endmodule`,
  },
  {
    id: 'icegates_and6',
    name: 'icegates_and6',
    title: 'And6',
    subtitle: 'iceGates · 6-Input AND Gate',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_and',
    description: '6-input AND gate from FPGAwars/iceGates.',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'c', name: 'c', direction: 'input', width: 1, type: 'bit' },
      { id: 'd', name: 'd', direction: 'input', width: 1, type: 'bit' },
      { id: 'e', name: 'e', direction: 'input', width: 1, type: 'bit' },
      { id: 'f', name: 'f', direction: 'input', width: 1, type: 'bit' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 2, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_and6 (input wire a, input wire b, input wire c, input wire d, input wire e, input wire f, output wire o);
  assign o = a & b & c & d & e & f;
endmodule`,
  },
  {
    id: 'icegates_and_bus2',
    name: 'icegates_and_bus2',
    title: 'And-Bus2',
    subtitle: 'iceGates · 2-Bit Reduction AND',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_and',
    description: '2-bit bus reduction AND gate (&a) from FPGAwars/iceGates.',
    ports: [
      { id: 'a', name: 'a[1:0]', direction: 'input', width: 2, type: 'bus' },
      { id: 'c', name: 'c', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_and_bus2 (input wire [1:0] a, output wire c);
  assign c = &a;
endmodule`,
  },
  {
    id: 'icegates_and_bus3',
    name: 'icegates_and_bus3',
    title: 'And-Bus3',
    subtitle: 'iceGates · 3-Bit Reduction AND',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_and',
    description: '3-bit bus reduction AND gate (&a) from FPGAwars/iceGates.',
    ports: [
      { id: 'a', name: 'a[2:0]', direction: 'input', width: 3, type: 'bus' },
      { id: 'c', name: 'c', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_and_bus3 (input wire [2:0] a, output wire c);
  assign c = &a;
endmodule`,
  },
  {
    id: 'icegates_and_bus4',
    name: 'icegates_and_bus4',
    title: 'And-Bus4',
    subtitle: 'iceGates · 4-Bit Reduction AND',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_and',
    description: '4-bit bus reduction AND gate (&a) from FPGAwars/iceGates.',
    ports: [
      { id: 'a', name: 'a[3:0]', direction: 'input', width: 4, type: 'bus' },
      { id: 'c', name: 'c', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_and_bus4 (input wire [3:0] a, output wire c);
  assign c = &a;
endmodule`,
  },
  {
    id: 'icegates_or2',
    name: 'icegates_or2',
    title: 'Or2',
    subtitle: 'iceGates · 2-Input OR Gate',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_or',
    description: '2-input OR gate from FPGAwars/iceGates.',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'c', name: 'c', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_or2 (input wire a, input wire b, output wire c);
  assign c = a | b;
endmodule`,
  },
  {
    id: 'icegates_or3',
    name: 'icegates_or3',
    title: 'Or3',
    subtitle: 'iceGates · 3-Input OR Gate',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_or',
    description: '3-input OR gate from FPGAwars/iceGates.',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'c', name: 'c', direction: 'input', width: 1, type: 'bit' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_or3 (input wire a, input wire b, input wire c, output wire o);
  assign o = a | b | c;
endmodule`,
  },
  {
    id: 'icegates_or4',
    name: 'icegates_or4',
    title: 'Or4',
    subtitle: 'iceGates · 4-Input OR Gate',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_or',
    description: '4-input OR gate from FPGAwars/iceGates.',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'c', name: 'c', direction: 'input', width: 1, type: 'bit' },
      { id: 'd', name: 'd', direction: 'input', width: 1, type: 'bit' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_or4 (input wire a, input wire b, input wire c, input wire d, output wire o);
  assign o = a | b | c | d;
endmodule`,
  },
  {
    id: 'icegates_or_bus2',
    name: 'icegates_or_bus2',
    title: 'Or-bus2',
    subtitle: 'iceGates · 2-Bit Reduction OR',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_or',
    description: '2-bit bus reduction OR gate (|i) from FPGAwars/iceGates.',
    ports: [
      { id: 'i', name: 'i[1:0]', direction: 'input', width: 2, type: 'bus' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_or_bus2 (input wire [1:0] i, output wire o);
  assign o = |i;
endmodule`,
  },
  {
    id: 'icegates_or_bus4',
    name: 'icegates_or_bus4',
    title: 'Or-bus4',
    subtitle: 'iceGates · 4-Bit Reduction OR',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_or',
    description: '4-bit bus reduction OR gate (|i) from FPGAwars/iceGates.',
    ports: [
      { id: 'i', name: 'i[3:0]', direction: 'input', width: 4, type: 'bus' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_or_bus4 (input wire [3:0] i, output wire o);
  assign o = |i;
endmodule`,
  },
  {
    id: 'icegates_xor2',
    name: 'icegates_xor2',
    title: 'Xor2',
    subtitle: 'iceGates · 2-Input XOR Gate',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_xor',
    description: '2-input XOR gate from FPGAwars/iceGates.',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'c', name: 'c', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_xor2 (input wire a, input wire b, output wire c);
  assign c = a ^ b;
endmodule`,
  },
  {
    id: 'icegates_xor_op4',
    name: 'icegates_xor_op4',
    title: 'Xor-op4',
    subtitle: 'iceGates · 4-Input XOR Gate',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_xor',
    description: '4-input parity XOR gate from FPGAwars/iceGates.',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'c', name: 'c', direction: 'input', width: 1, type: 'bit' },
      { id: 'd', name: 'd', direction: 'input', width: 1, type: 'bit' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_xor_op4 (input wire a, input wire b, input wire c, input wire d, output wire o);
  assign o = a ^ b ^ c ^ d;
endmodule`,
  },
  {
    id: 'icegates_nand2',
    name: 'icegates_nand2',
    title: 'Nand2',
    subtitle: 'iceGates · 2-Input NAND Gate',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_and',
    description: '2-input NAND gate from FPGAwars/iceGates.',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_nand2 (input wire a, input wire b, output wire o);
  assign o = ~(a & b);
endmodule`,
  },
  {
    id: 'icegates_nor',
    name: 'icegates_nor',
    title: 'Nor',
    subtitle: 'iceGates · 2-Input NOR Gate',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_or',
    description: '2-input NOR gate from FPGAwars/iceGates.',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'b', name: 'b', direction: 'input', width: 1, type: 'bit' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_nor (input wire a, input wire b, output wire o);
  assign o = ~(a | b);
endmodule`,
  },
  {
    id: 'icegates_nor_bus4',
    name: 'icegates_nor_bus4',
    title: 'Nor-bus4',
    subtitle: 'iceGates · 4-Bit Reduction NOR',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_or',
    description: '4-bit reduction NOR gate (~(|i)) from FPGAwars/iceGates.',
    ports: [
      { id: 'i', name: 'i[3:0]', direction: 'input', width: 4, type: 'bus' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_nor_bus4 (input wire [3:0] i, output wire o);
  assign o = ~(|i);
endmodule`,
  },
  {
    id: 'icegates_not',
    name: 'icegates_not',
    title: 'Not',
    subtitle: 'iceGates · 1-Bit Inverter',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_not',
    description: '1-bit NOT inverter from FPGAwars/iceGates.',
    ports: [
      { id: 'a', name: 'a', direction: 'input', width: 1, type: 'bit' },
      { id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_not (input wire a, output wire q);
  assign q = ~a;
endmodule`,
  },
  {
    id: 'icegates_not_x04',
    name: 'icegates_not_x04',
    title: 'Not-x04',
    subtitle: 'iceGates · 4-Bit Bus Inverter',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_not',
    description: '4-bit bitwise inverter from FPGAwars/iceGates.',
    ports: [
      { id: 'i', name: 'i[3:0]', direction: 'input', width: 4, type: 'bus' },
      { id: 'o', name: 'o[3:0]', direction: 'output', width: 4, type: 'bus' },
    ],
    parameters: [],
    resources: { luts: 4, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_not_x04 (input wire [3:0] i, output wire [3:0] o);
  assign o = ~i;
endmodule`,
  },
  {
    id: 'icegates_not_x08',
    name: 'icegates_not_x08',
    title: 'Not-x08',
    subtitle: 'iceGates · 8-Bit Bus Inverter',
    category: 'dsp',
    collection: 'iceGates',
    colorTheme: 'orange',
    symbolKey: 'gate_not',
    description: '8-bit bitwise inverter from FPGAwars/iceGates.',
    ports: [
      { id: 'i', name: 'i[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'o', name: 'o[7:0]', direction: 'output', width: 8, type: 'bus' },
    ],
    parameters: [],
    resources: { luts: 8, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icegates_not_x08 (input wire [7:0] i, output wire [7:0] o);
  assign o = ~i;
endmodule`,
  },

  // =========================================================================
  // 4. ICEMUX COLLECTION (collection: 'iceMux')
  // =========================================================================
  {
    id: 'icemux_demux_1_2',
    name: 'icemux_demux_1_2',
    title: 'DeMux-1-2',
    subtitle: 'iceMux · 1-to-2 Bit Demultiplexer',
    category: 'processor-bus',
    collection: 'iceMux',
    colorTheme: 'orange',
    symbolKey: 'mux_2_1',
    description: '1-to-2 single-bit demultiplexer routing input i to o0 (sel=0) or o1 (sel=1).',
    ports: [
      { id: 'i', name: 'i', direction: 'input', width: 1, type: 'bit' },
      { id: 'sel', name: 'sel', direction: 'input', width: 1, type: 'bit' },
      { id: 'o1', name: 'o1', direction: 'output', width: 1, type: 'bit' },
      { id: 'o0', name: 'o0', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 2, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icemux_demux_1_2 (
  input  wire i,
  input  wire sel,
  output wire o1,
  output wire o0
);
  assign o0 = (~sel) & i;
  assign o1 = sel & i;
endmodule`,
  },
  {
    id: 'icemux_demux_1_2_bus',
    name: 'icemux_demux_1_2_bus',
    title: 'DeMux-1-2-Bus',
    subtitle: 'iceMux · 1-to-2 Paired Bus Output',
    category: 'processor-bus',
    collection: 'iceMux',
    colorTheme: 'orange',
    symbolKey: 'mux_2_1',
    description: '1-to-2 demultiplexer outputting combined 2-bit vector o[1:0] = {o1, o0}.',
    ports: [
      { id: 'i', name: 'i', direction: 'input', width: 1, type: 'bit' },
      { id: 'sel', name: 'sel', direction: 'input', width: 1, type: 'bit' },
      { id: 'o', name: 'o[1:0]', direction: 'output', width: 2, type: 'bus' },
    ],
    parameters: [],
    resources: { luts: 2, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icemux_demux_1_2_bus (
  input  wire       i,
  input  wire       sel,
  output wire [1:0] o
);
  assign o[0] = (~sel) & i;
  assign o[1] = sel & i;
endmodule`,
  },
  {
    id: 'icemux_demux_1_2_verilog',
    name: 'icemux_demux_1_2_verilog',
    title: 'DeMux-1-2-verilog',
    subtitle: 'iceMux · Behavioral 1-to-2 DeMux',
    category: 'processor-bus',
    collection: 'iceMux',
    colorTheme: 'orange',
    symbolKey: 'mux_2_1',
    description: 'Parameterized-width behavioral 1-to-2 demultiplexer from FPGAwars/iceMux.',
    ports: [
      { id: 'i', name: 'i', direction: 'input', width: 1, type: 'bit' },
      { id: 'sel', name: 'sel', direction: 'input', width: 1, type: 'bit' },
      { id: 'o1', name: 'o1', direction: 'output', width: 1, type: 'bit' },
      { id: 'o0', name: 'o0', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [
      {
        name: 'W',
        type: 'number',
        defaultValue: 1,
        description: 'Data path bit width',
        options: ['1', '2', '4', '8', '16', '32'],
        optionLabels: {
          '1': '1 bit (Default)',
          '8': '8 bits (Byte)',
          '16': '16 bits',
          '32': '32 bits',
        },
      },
    ],
    resources: { luts: 2, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icemux_demux_1_2_verilog #(
  parameter integer W = 1
) (
  input  wire [W-1:0] i,
  input  wire         sel,
  output reg  [W-1:0] o1,
  output reg  [W-1:0] o0
);
  always @(*) begin
    if (sel) begin
      o1 = i;
      o0 = {W{1'b0}};
    end else begin
      o1 = {W{1'b0}};
      o0 = i;
    end
  end
endmodule`,
  },
  {
    id: 'icemux_demux_1_4',
    name: 'icemux_demux_1_4',
    title: 'DeMux-1-4',
    subtitle: 'iceMux · 1-to-4 Demultiplexer',
    category: 'processor-bus',
    collection: 'iceMux',
    colorTheme: 'orange',
    symbolKey: 'mux_2_1',
    description: '1-to-4 single-bit demultiplexer with 2-bit selector sel[1:0].',
    ports: [
      { id: 'i', name: 'i', direction: 'input', width: 1, type: 'bit' },
      { id: 'sel', name: 'sel[1:0]', direction: 'input', width: 2, type: 'bus' },
      { id: 'o3', name: 'o3', direction: 'output', width: 1, type: 'bit' },
      { id: 'o2', name: 'o2', direction: 'output', width: 1, type: 'bit' },
      { id: 'o1', name: 'o1', direction: 'output', width: 1, type: 'bit' },
      { id: 'o0', name: 'o0', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 4, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icemux_demux_1_4 (
  input  wire       i,
  input  wire [1:0] sel,
  output wire       o3,
  output wire       o2,
  output wire       o1,
  output wire       o0
);
  assign o0 = (sel == 2'd0) ? i : 1'b0;
  assign o1 = (sel == 2'd1) ? i : 1'b0;
  assign o2 = (sel == 2'd2) ? i : 1'b0;
  assign o3 = (sel == 2'd3) ? i : 1'b0;
endmodule`,
  },
  {
    id: 'icemux_demux_1_2_8bit',
    name: 'icemux_demux_1_2_8bit',
    title: 'DeMux-1-2 (8-bit)',
    subtitle: 'iceMux · 8-Bit 1-to-2 Bus DeMux',
    category: 'processor-bus',
    collection: 'iceMux',
    colorTheme: 'orange',
    symbolKey: 'mux_2_1',
    description: '8-bit wide 1-to-2 bus demultiplexer from FPGAwars/iceMux.',
    ports: [
      { id: 'i', name: 'i[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'sel', name: 'sel', direction: 'input', width: 1, type: 'bit' },
      { id: 'o1', name: 'o1[7:0]', direction: 'output', width: 8, type: 'bus' },
      { id: 'o0', name: 'o0[7:0]', direction: 'output', width: 8, type: 'bus' },
    ],
    parameters: [],
    resources: { luts: 16, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icemux_demux_1_2_8bit (
  input  wire [7:0] i,
  input  wire       sel,
  output wire [7:0] o1,
  output wire [7:0] o0
);
  assign o0 = sel ? 8'd0 : i;
  assign o1 = sel ? i : 8'd0;
endmodule`,
  },
  {
    id: 'icemux_mux_4_1',
    name: 'icemux_mux_4_1',
    title: 'Mux-4-1',
    subtitle: 'iceMux · 4-to-1 Multiplexer',
    category: 'processor-bus',
    collection: 'iceMux',
    colorTheme: 'orange',
    symbolKey: 'mux_2_1',
    description: '4-to-1 multiplexer from FPGAwars/iceMux.',
    ports: [
      { id: 'i3', name: 'i3', direction: 'input', width: 1, type: 'bit' },
      { id: 'i2', name: 'i2', direction: 'input', width: 1, type: 'bit' },
      { id: 'i1', name: 'i1', direction: 'input', width: 1, type: 'bit' },
      { id: 'i0', name: 'i0', direction: 'input', width: 1, type: 'bit' },
      { id: 'sel', name: 'sel[1:0]', direction: 'input', width: 2, type: 'bus' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 2, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icemux_mux_4_1 (
  input  wire       i3,
  input  wire       i2,
  input  wire       i1,
  input  wire       i0,
  input  wire [1:0] sel,
  output reg        o
);
  always @(*) begin
    case (sel)
      2'd0: o = i0;
      2'd1: o = i1;
      2'd2: o = i2;
      default: o = i3;
    endcase
  end
endmodule`,
  },
  {
    id: 'icemux_mux_2_1_8bit',
    name: 'icemux_mux_2_1_8bit',
    title: 'Mux-2-1 (8-bit)',
    subtitle: 'iceMux · 8-Bit 2-to-1 Bus Mux',
    category: 'processor-bus',
    collection: 'iceMux',
    colorTheme: 'orange',
    symbolKey: 'mux_2_1',
    description: '8-bit bus 2-to-1 multiplexer from FPGAwars/iceMux.',
    ports: [
      { id: 'i1', name: 'i1[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'i0', name: 'i0[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'sel', name: 'sel', direction: 'input', width: 1, type: 'bit' },
      { id: 'o', name: 'o[7:0]', direction: 'output', width: 8, type: 'bus' },
    ],
    parameters: [],
    resources: { luts: 8, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icemux_mux_2_1_8bit (
  input  wire [7:0] i1,
  input  wire [7:0] i0,
  input  wire       sel,
  output wire [7:0] o
);
  assign o = sel ? i1 : i0;
endmodule`,
  },

  // =========================================================================
  // 5. ICEFF COLLECTION (collection: 'iceFF')
  // =========================================================================
  {
    id: 'iceff_dff',
    name: 'iceff_dff',
    title: 'DFF',
    subtitle: 'iceFF · D Flip-Flop w/ Load',
    category: 'clock-system',
    collection: 'iceFF',
    colorTheme: 'orange',
    symbolKey: 'ff_block',
    description: 'D flip-flop with synchronous load enable from FPGAwars/iceFF.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'd', name: 'd', direction: 'input', width: 1, type: 'bit' },
      { id: 'load', name: 'load', direction: 'input', width: 1, type: 'bit' },
      { id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INI', type: 'boolean', defaultValue: false, description: 'Initial state' }],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module iceff_dff #(
  parameter [0:0] INI = 1'b0
) (
  input  wire clk,
  input  wire d,
  input  wire load,
  output reg  q = INI
);
  always @(posedge clk) begin
    if (load) q <= d;
  end
endmodule`,
  },
  {
    id: 'iceff_dff_rst',
    name: 'iceff_dff_rst',
    title: 'DFF-rst',
    subtitle: 'iceFF · D Flip-Flop w/ Load & Reset',
    category: 'clock-system',
    collection: 'iceFF',
    colorTheme: 'orange',
    symbolKey: 'ff_block',
    description: 'D flip-flop with synchronous reset and load enable from FPGAwars/iceFF.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst', name: 'rst', direction: 'input', width: 1, type: 'reset' },
      { id: 'd', name: 'd', direction: 'input', width: 1, type: 'bit' },
      { id: 'load', name: 'load', direction: 'input', width: 1, type: 'bit' },
      { id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INI', type: 'boolean', defaultValue: false, description: 'Initial / reset state' }],
    resources: { luts: 2, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module iceff_dff_rst #(
  parameter [0:0] INI = 1'b0
) (
  input  wire clk,
  input  wire rst,
  input  wire d,
  input  wire load,
  output reg  q = INI
);
  always @(posedge clk) begin
    if (rst) q <= INI;
    else if (load) q <= d;
  end
endmodule`,
  },
  {
    id: 'iceff_sys_dff',
    name: 'iceff_sys_dff',
    title: 'Sys-DFF',
    subtitle: 'iceFF · System D Flip-Flop',
    category: 'clock-system',
    collection: 'iceFF',
    colorTheme: 'orange',
    symbolKey: 'ff_block',
    description: 'Single-cycle system D flip-flop from FPGAwars/iceFF.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'd', name: 'd', direction: 'input', width: 1, type: 'bit' },
      { id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INI', type: 'boolean', defaultValue: false, description: 'Initial state' }],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module iceff_sys_dff #(
  parameter [0:0] INI = 1'b0
) (
  input  wire clk,
  input  wire d,
  output reg  q = INI
);
  always @(posedge clk) begin
    q <= d;
  end
endmodule`,
  },
  {
    id: 'iceff_sys_dff_ld',
    name: 'iceff_sys_dff_ld',
    title: 'Sys-DFF-ld',
    subtitle: 'iceFF · System DFF w/ Serial In & Load',
    category: 'clock-system',
    collection: 'iceFF',
    colorTheme: 'orange',
    symbolKey: 'ff_block',
    description: 'System DFF shifting si on clock or loading parallel d when load=1 (FPGAwars/iceFF).',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'si', name: 'si', direction: 'input', width: 1, type: 'bit' },
      { id: 'd', name: 'd', direction: 'input', width: 1, type: 'bit' },
      { id: 'load', name: 'load', direction: 'input', width: 1, type: 'bit' },
      { id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INI', type: 'boolean', defaultValue: false, description: 'Initial state' }],
    resources: { luts: 2, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module iceff_sys_dff_ld #(
  parameter [0:0] INI = 1'b0
) (
  input  wire clk,
  input  wire si,
  input  wire d,
  input  wire load,
  output reg  q = INI
);
  always @(posedge clk) begin
    q <= load ? d : si;
  end
endmodule`,
  },
  {
    id: 'iceff_sys_dff_rst',
    name: 'iceff_sys_dff_rst',
    title: 'Sys-DFF-rst',
    subtitle: 'iceFF · System DFF w/ Reset',
    category: 'clock-system',
    collection: 'iceFF',
    colorTheme: 'orange',
    symbolKey: 'ff_block',
    description: 'System D flip-flop with synchronous reset from FPGAwars/iceFF.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst', name: 'rst', direction: 'input', width: 1, type: 'reset' },
      { id: 'd', name: 'd', direction: 'input', width: 1, type: 'bit' },
      { id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INI', type: 'boolean', defaultValue: false, description: 'Initial / reset state' }],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module iceff_sys_dff_rst #(
  parameter [0:0] INI = 1'b0
) (
  input  wire clk,
  input  wire rst,
  input  wire d,
  output reg  q = INI
);
  always @(posedge clk) begin
    if (rst) q <= INI;
    else q <= d;
  end
endmodule`,
  },
  {
    id: 'iceff_sys_dff_ld_rst',
    name: 'iceff_sys_dff_ld_rst',
    title: 'Sys-DFF-ld-rst',
    subtitle: 'iceFF · System DFF w/ Load & Reset',
    category: 'clock-system',
    collection: 'iceFF',
    colorTheme: 'orange',
    symbolKey: 'ff_block',
    description: 'System DFF with synchronous reset, serial shift si, and parallel load d.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst', name: 'rst', direction: 'input', width: 1, type: 'reset' },
      { id: 'si', name: 'si', direction: 'input', width: 1, type: 'bit' },
      { id: 'd', name: 'd', direction: 'input', width: 1, type: 'bit' },
      { id: 'load', name: 'load', direction: 'input', width: 1, type: 'bit' },
      { id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INI', type: 'boolean', defaultValue: false, description: 'Initial / reset state' }],
    resources: { luts: 2, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module iceff_sys_dff_ld_rst #(
  parameter [0:0] INI = 1'b0
) (
  input  wire clk,
  input  wire rst,
  input  wire si,
  input  wire d,
  input  wire load,
  output reg  q = INI
);
  always @(posedge clk) begin
    if (rst) q <= INI;
    else if (load) q <= d;
    else q <= si;
  end
endmodule`,
  },
  {
    id: 'iceff_rs_ff_reset',
    name: 'iceff_rs_ff_reset',
    title: 'RS-FF-reset',
    subtitle: 'iceFF · SR Latch (Reset Priority)',
    category: 'clock-system',
    collection: 'iceFF',
    colorTheme: 'orange',
    symbolKey: 'ff_block',
    description: 'Synchronous RS flip-flop with reset priority when both set and reset assert.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'set', name: 'set', direction: 'input', width: 1, type: 'bit' },
      { id: 'reset', name: 'reset', direction: 'input', width: 1, type: 'reset' },
      { id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INI', type: 'boolean', defaultValue: false, description: 'Initial state' }],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module iceff_rs_ff_reset #(
  parameter [0:0] INI = 1'b0
) (
  input  wire clk,
  input  wire set,
  input  wire reset,
  output reg  q = INI
);
  always @(posedge clk) begin
    if (reset) q <= 1'b0;
    else if (set) q <= 1'b1;
  end
endmodule`,
  },
  {
    id: 'iceff_rs_ff_set',
    name: 'iceff_rs_ff_set',
    title: 'RS-FF-set',
    subtitle: 'iceFF · SR Latch (Set Priority)',
    category: 'clock-system',
    collection: 'iceFF',
    colorTheme: 'orange',
    symbolKey: 'ff_block',
    description: 'Synchronous RS flip-flop with set priority when both set and reset assert.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'set', name: 'set', direction: 'input', width: 1, type: 'bit' },
      { id: 'reset', name: 'reset', direction: 'input', width: 1, type: 'reset' },
      { id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INI', type: 'boolean', defaultValue: false, description: 'Initial state' }],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module iceff_rs_ff_set #(
  parameter [0:0] INI = 1'b0
) (
  input  wire clk,
  input  wire set,
  input  wire reset,
  output reg  q = INI
);
  always @(posedge clk) begin
    if (set) q <= 1'b1;
    else if (reset) q <= 1'b0;
  end
endmodule`,
  },
  {
    id: 'iceff_tff',
    name: 'iceff_tff',
    title: 'TFF',
    subtitle: 'iceFF · Toggle Flip-Flop w/ Enable',
    category: 'clock-system',
    collection: 'iceFF',
    colorTheme: 'orange',
    symbolKey: 'ff_block',
    description: 'T flip-flop inverting q when t=1 on rising clk (FPGAwars/iceFF).',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 't', name: 't', direction: 'input', width: 1, type: 'bit' },
      { id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INI', type: 'boolean', defaultValue: false, description: 'Initial state' }],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module iceff_tff #(
  parameter [0:0] INI = 1'b0
) (
  input  wire clk,
  input  wire t,
  output reg  q = INI
);
  always @(posedge clk) begin
    if (t) q <= ~q;
  end
endmodule`,
  },
  {
    id: 'iceff_tff_rst',
    name: 'iceff_tff_rst',
    title: 'TFF-rst',
    subtitle: 'iceFF · Toggle Flip-Flop w/ Reset',
    category: 'clock-system',
    collection: 'iceFF',
    colorTheme: 'orange',
    symbolKey: 'ff_block',
    description: 'T flip-flop with synchronous reset and toggle enable t (FPGAwars/iceFF).',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst', name: 'rst', direction: 'input', width: 1, type: 'reset' },
      { id: 't', name: 't', direction: 'input', width: 1, type: 'bit' },
      { id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INI', type: 'boolean', defaultValue: false, description: 'Initial / reset state' }],
    resources: { luts: 2, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module iceff_tff_rst #(
  parameter [0:0] INI = 1'b0
) (
  input  wire clk,
  input  wire rst,
  input  wire t,
  output reg  q = INI
);
  always @(posedge clk) begin
    if (rst) q <= INI;
    else if (t) q <= ~q;
  end
endmodule`,
  },
  {
    id: 'iceff_sys_tff',
    name: 'iceff_sys_tff',
    title: 'Sys-TFF',
    subtitle: 'iceFF · System Free-Toggle TFF',
    category: 'clock-system',
    collection: 'iceFF',
    colorTheme: 'orange',
    symbolKey: 'ff_block',
    description: 'System toggle flip-flop toggling every clock cycle (divide-by-2).',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INI', type: 'boolean', defaultValue: false, description: 'Initial state' }],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module iceff_sys_tff #(
  parameter [0:0] INI = 1'b0
) (
  input  wire clk,
  output reg  q = INI
);
  always @(posedge clk) begin
    q <= ~q;
  end
endmodule`,
  },
  {
    id: 'iceff_sys_tff_rst',
    name: 'iceff_sys_tff_rst',
    title: 'Sys-TFF-rst',
    subtitle: 'iceFF · System Toggle TFF w/ Reset',
    category: 'clock-system',
    collection: 'iceFF',
    colorTheme: 'orange',
    symbolKey: 'ff_block',
    description: 'System divide-by-2 toggle flip-flop with synchronous reset.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst', name: 'rst', direction: 'input', width: 1, type: 'reset' },
      { id: 'q', name: 'q', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INI', type: 'boolean', defaultValue: false, description: 'Initial / reset state' }],
    resources: { luts: 1, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module iceff_sys_tff_rst #(
  parameter [0:0] INI = 1'b0
) (
  input  wire clk,
  input  wire rst,
  output reg  q = INI
);
  always @(posedge clk) begin
    if (rst) q <= INI;
    else q <= ~q;
  end
endmodule`,
  },

  // =========================================================================
  // 6. ICECOUNTER COLLECTION (collection: 'iceCounter')
  // =========================================================================
  {
    id: 'icecounter_m_rst_02',
    name: 'icecounter_m_rst_02',
    title: 'Counter-M-rst (02-Bits)',
    subtitle: 'iceCounter · 2-Bit Modulo Counter w/ Reset',
    category: 'clock-system',
    collection: 'iceCounter',
    colorTheme: 'gold',
    symbolKey: 'counter_block',
    description: '2-bit modulo-M up counter with reset and terminal max pulse from FPGAwars/iceCounter.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst', name: 'rst', direction: 'input', width: 1, type: 'reset' },
      { id: 'm', name: 'm[1:0]', direction: 'input', width: 2, type: 'bus' },
      { id: 'cnt', name: 'cnt', direction: 'input', width: 1, type: 'bit' },
      { id: 'q', name: 'q[1:0]', direction: 'output', width: 2, type: 'bus' },
      { id: 'max', name: 'max', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INI', type: 'number', defaultValue: 0, description: 'Reset counter value' }],
    resources: { luts: 5, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icecounter_m_rst_02 #(
  parameter integer INI = 0
) (
  input  wire       clk,
  input  wire       rst,
  input  wire [1:0] m,
  input  wire       cnt,
  output reg  [1:0] q = INI[1:0],
  output wire       max
);
  assign max = (q == m) & cnt;
  always @(posedge clk) begin
    if (rst) q <= INI[1:0];
    else if (cnt) q <= (q >= m) ? 2'd0 : q + 1'b1;
  end
endmodule`,
  },
  {
    id: 'icecounter_m_rst_04',
    name: 'icecounter_m_rst_04',
    title: 'Counter-M-rst (04-Bits)',
    subtitle: 'iceCounter · 4-Bit Modulo Counter w/ Reset',
    category: 'clock-system',
    collection: 'iceCounter',
    colorTheme: 'gold',
    symbolKey: 'counter_block',
    description: '4-bit modulo-M up counter with reset and overflow pulse from FPGAwars/iceCounter.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst', name: 'rst', direction: 'input', width: 1, type: 'reset' },
      { id: 'm', name: 'm[3:0]', direction: 'input', width: 4, type: 'bus' },
      { id: 'cnt', name: 'cnt', direction: 'input', width: 1, type: 'bit' },
      { id: 'q', name: 'q[3:0]', direction: 'output', width: 4, type: 'bus' },
      { id: 'max', name: 'max', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INI', type: 'number', defaultValue: 0, description: 'Reset counter value' }],
    resources: { luts: 8, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icecounter_m_rst_04 #(
  parameter integer INI = 0
) (
  input  wire       clk,
  input  wire       rst,
  input  wire [3:0] m,
  input  wire       cnt,
  output reg  [3:0] q = INI[3:0],
  output wire       max
);
  assign max = (q == m) & cnt;
  always @(posedge clk) begin
    if (rst) q <= INI[3:0];
    else if (cnt) q <= (q >= m) ? 4'd0 : q + 1'b1;
  end
endmodule`,
  },
  {
    id: 'icecounter_m_rst_08',
    name: 'icecounter_m_rst_08',
    title: 'Counter-M-rst (08-Bits)',
    subtitle: 'iceCounter · 8-Bit Modulo Counter w/ Reset',
    category: 'clock-system',
    collection: 'iceCounter',
    colorTheme: 'gold',
    symbolKey: 'counter_block',
    description: '8-bit modulo-M up counter with reset and terminal pulse from FPGAwars/iceCounter.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst', name: 'rst', direction: 'input', width: 1, type: 'reset' },
      { id: 'm', name: 'm[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'cnt', name: 'cnt', direction: 'input', width: 1, type: 'bit' },
      { id: 'q', name: 'q[7:0]', direction: 'output', width: 8, type: 'bus' },
      { id: 'max', name: 'max', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INI', type: 'number', defaultValue: 0, description: 'Reset counter value' }],
    resources: { luts: 14, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icecounter_m_rst_08 #(
  parameter integer INI = 0
) (
  input  wire       clk,
  input  wire       rst,
  input  wire [7:0] m,
  input  wire       cnt,
  output reg  [7:0] q = INI[7:0],
  output wire       max
);
  assign max = (q == m) & cnt;
  always @(posedge clk) begin
    if (rst) q <= INI[7:0];
    else if (cnt) q <= (q >= m) ? 8'd0 : q + 1'b1;
  end
endmodule`,
  },
  {
    id: 'icecounter_m_rst_32',
    name: 'icecounter_m_rst_32',
    title: 'Counter-M-rst (32-Bits)',
    subtitle: 'iceCounter · 32-Bit Parameterized Counter',
    category: 'clock-system',
    collection: 'iceCounter',
    colorTheme: 'gold',
    symbolKey: 'counter_block',
    description: '32-bit modulo-M counter with reset and configurable W bit-width from FPGAwars/iceCounter.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst', name: 'rst', direction: 'input', width: 1, type: 'reset' },
      { id: 'm', name: 'm[31:0]', direction: 'input', width: 32, type: 'bus' },
      { id: 'cnt', name: 'cnt', direction: 'input', width: 1, type: 'bit' },
      { id: 'q', name: 'q[31:0]', direction: 'output', width: 32, type: 'bus' },
      { id: 'max', name: 'max', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [
      {
        name: 'W',
        type: 'number',
        defaultValue: 32,
        description: 'Counter bit-width',
        options: ['4', '8', '12', '16', '20', '24', '32'],
        optionLabels: {
          '8': '8 bits',
          '16': '16 bits',
          '32': '32 bits (Default)',
        },
      },
      { name: 'INI', type: 'number', defaultValue: 0, description: 'Reset value' },
    ],
    resources: { luts: 44, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module icecounter_m_rst_32 #(
  parameter integer W = 32,
  parameter integer INI = 0
) (
  input  wire         clk,
  input  wire         rst,
  input  wire [W-1:0] m,
  input  wire         cnt,
  output reg  [W-1:0] q = INI,
  output wire         max
);
  assign max = (q == m) & cnt;
  always @(posedge clk) begin
    if (rst) q <= INI;
    else if (cnt) q <= (q >= m) ? {W{1'b0}} : q + 1'b1;
  end
endmodule`,
  },

  // =========================================================================
  // 7. ICESERIAL COLLECTION (collection: 'iceSerial')
  // =========================================================================
  {
    id: 'iceserial_tx_sys',
    name: 'iceserial_tx_sys',
    title: 'Serial-TX-sys',
    subtitle: 'iceSerial · Synchronous UART Transmitter',
    category: 'networking',
    collection: 'iceSerial',
    colorTheme: 'teal',
    symbolKey: 'uart_arrows',
    description: 'Official FPGAwars/iceSerial 8N1 UART transmitter with busy & done strobes.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'data', name: 'data[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'txmit', name: 'txmit', direction: 'input', width: 1, type: 'bit' },
      { id: 'TX', name: 'TX', direction: 'output', width: 1, type: 'bit' },
      { id: 'busy', name: 'busy', direction: 'output', width: 1, type: 'bit' },
      { id: 'done', name: 'done', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [
      {
        name: 'SCLK',
        type: 'number',
        defaultValue: 25000000,
        description: 'System clock frequency (Hz)',
        options: ['12000000', '25000000', '50000000', '75000000', '100000000'],
        optionLabels: {
          '12000000': '12 MHz',
          '25000000': '25 MHz (Colorlight Y1 · Default)',
          '50000000': '50 MHz',
          '75000000': '75 MHz',
          '100000000': '100 MHz',
        },
      },
      {
        name: 'BAUD',
        type: 'number',
        defaultValue: 115200,
        description: 'UART baud rate (bps)',
        options: ['9600', '19200', '38400', '57600', '115200', '230400', '460800', '921600'],
        optionLabels: {
          '115200': '115200 bps (Default)',
          '921600': '921600 bps (High Speed)',
        },
      },
    ],
    resources: { luts: 42, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module iceserial_tx_sys #(
  parameter integer SCLK = 25000000,
  parameter integer BAUD = 115200
) (
  input  wire       clk,
  input  wire [7:0] data,
  input  wire       txmit,
  output reg        TX = 1'b1,
  output wire       busy,
  output reg        done = 1'b0
);
  localparam integer DIV = (SCLK / BAUD);
  reg [15:0] divcnt = 16'd0;
  reg [9:0]  shreg = 10'h3FF;
  reg [3:0]  bitcnt = 4'd0;
  reg        state = 1'b0;
  reg        txmit_d = 1'b0;
  wire txmit_tic = txmit & ~txmit_d;

  assign busy = state;

  always @(posedge clk) begin
    txmit_d <= txmit;
    done <= 1'b0;
    if (!state) begin
      TX <= 1'b1;
      divcnt <= 16'd0;
      bitcnt <= 4'd0;
      if (txmit_tic) begin
        shreg <= {1'b1, data, 1'b0};
        state <= 1'b1;
      end
    end else begin
      if (divcnt == DIV - 1) begin
        divcnt <= 16'd0;
        TX <= shreg[0];
        shreg <= {1'b1, shreg[9:1]};
        if (bitcnt == 4'd9) begin
          state <= 1'b0;
          done <= 1'b1;
        end else begin
          bitcnt <= bitcnt + 1'b1;
        end
      end else begin
        divcnt <= divcnt + 1'b1;
      end
    end
  end
endmodule`,
  },
  {
    id: 'iceserial_serializer_tx_reg',
    name: 'iceserial_serializer_tx_reg',
    title: 'Serializer-TX-reg',
    subtitle: 'iceSerial · Registered Serial Frame TX',
    category: 'networking',
    collection: 'iceSerial',
    colorTheme: 'teal',
    symbolKey: 'uart_arrows',
    description: '10-bit serial frame shift-register transmitter with configurable Start/Stop framing (iceSerial).',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'data', name: 'data[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'txmit', name: 'txmit', direction: 'input', width: 1, type: 'bit' },
      { id: 'TX', name: 'TX', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [
      {
        name: 'SCLK',
        type: 'number',
        defaultValue: 25000000,
        description: 'System clock frequency (Hz)',
        options: ['12000000', '25000000', '50000000', '75000000', '100000000'],
        optionLabels: {
          '12000000': '12 MHz',
          '25000000': '25 MHz (Colorlight Y1 · Default)',
          '50000000': '50 MHz',
          '75000000': '75 MHz',
          '100000000': '100 MHz',
        },
      },
      {
        name: 'BAUD',
        type: 'number',
        defaultValue: 115200,
        description: 'Baud rate (bps)',
        options: ['9600', '19200', '38400', '57600', '115200', '230400', '460800', '921600'],
        optionLabels: {
          '115200': '115200 bps (Default)',
          '921600': '921600 bps (High Speed)',
        },
      },
      { name: 'START_BIT', type: 'boolean', defaultValue: false, description: 'Start bit polarity (0 for standard UART)' },
    ],
    resources: { luts: 38, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module iceserial_serializer_tx_reg #(
  parameter integer SCLK = 25000000,
  parameter integer BAUD = 115200,
  parameter [0:0] START_BIT = 1'b0
) (
  input  wire       clk,
  input  wire [7:0] data,
  input  wire       txmit,
  output reg        TX = 1'b1
);
  localparam integer DIV = (SCLK / BAUD);
  reg [15:0] divcnt = 16'd0;
  reg [9:0]  shreg = 10'h3FF;
  reg [3:0]  bits = 4'd0;
  reg        active = 1'b0;

  always @(posedge clk) begin
    if (!active) begin
      TX <= 1'b1;
      if (txmit) begin
        shreg <= {1'b1, data, START_BIT};
        bits <= 4'd10;
        divcnt <= 16'd0;
        active <= 1'b1;
      end
    end else if (divcnt == DIV - 1) begin
      divcnt <= 16'd0;
      TX <= shreg[0];
      shreg <= {1'b1, shreg[9:1]};
      if (bits == 4'd1) active <= 1'b0;
      else bits <= bits - 1'b1;
    end else begin
      divcnt <= divcnt + 1'b1;
    end
  end
endmodule`,
  },
  {
    id: 'iceserial_rx_block',
    name: 'iceserial_rx_block',
    title: 'Serial-rx-block',
    subtitle: 'iceSerial · 8N1 UART Receiver',
    category: 'networking',
    collection: 'iceSerial',
    colorTheme: 'teal',
    symbolKey: 'uart_arrows',
    description: 'Mid-bit sampled 8N1 UART receiver outputting byte data, busy flag, and rcv strobe.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'RX', name: 'RX', direction: 'input', width: 1, type: 'bit' },
      { id: 'data', name: 'data[7:0]', direction: 'output', width: 8, type: 'bus' },
      { id: 'busy', name: 'busy', direction: 'output', width: 1, type: 'bit' },
      { id: 'rcv', name: 'rcv', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [
      {
        name: 'SCLK',
        type: 'number',
        defaultValue: 25000000,
        description: 'System clock frequency (Hz)',
        options: ['12000000', '25000000', '50000000', '75000000', '100000000'],
        optionLabels: {
          '12000000': '12 MHz',
          '25000000': '25 MHz (Colorlight Y1 · Default)',
          '50000000': '50 MHz',
          '75000000': '75 MHz',
          '100000000': '100 MHz',
        },
      },
      {
        name: 'BAUD',
        type: 'number',
        defaultValue: 115200,
        description: 'UART baud rate (bps)',
        options: ['9600', '19200', '38400', '57600', '115200', '230400', '460800', '921600'],
        optionLabels: {
          '115200': '115200 bps (Default)',
          '921600': '921600 bps (High Speed)',
        },
      },
    ],
    resources: { luts: 54, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module iceserial_rx_block #(
  parameter integer SCLK = 25000000,
  parameter integer BAUD = 115200
) (
  input  wire       clk,
  input  wire       RX,
  output reg  [7:0] data = 8'd0,
  output reg        busy = 1'b0,
  output reg        rcv = 1'b0
);
  localparam integer BIT_TICKS = (SCLK / BAUD);
  localparam integer HALF_TICKS = (BIT_TICKS / 2);
  reg rx_sync0 = 1'b1, rx_sync1 = 1'b1, rx_prev = 1'b1;
  reg [15:0] cnt = 16'd0;
  reg [3:0]  bit_idx = 4'd0;
  reg [7:0]  shreg = 8'd0;
  reg [1:0]  state = 2'd0;

  always @(posedge clk) begin
    rx_sync0 <= RX;
    rx_sync1 <= rx_sync0;
    rx_prev  <= rx_sync1;
    rcv <= 1'b0;

    case (state)
      2'd0: begin
        busy <= 1'b0;
        if (rx_prev && !rx_sync1) begin
          state <= 2'd1;
          busy <= 1'b1;
          cnt <= 16'd0;
        end
      end
      2'd1: begin
        if (cnt >= HALF_TICKS) begin
          cnt <= 16'd0;
          if (!rx_sync1) begin
            state <= 2'd2;
            bit_idx <= 4'd0;
          end else begin
            state <= 2'd0;
          end
        end else begin
          cnt <= cnt + 1'b1;
        end
      end
      2'd2: begin
        if (cnt >= BIT_TICKS - 1) begin
          cnt <= 16'd0;
          shreg <= {rx_sync1, shreg[7:1]};
          if (bit_idx == 4'd7) state <= 2'd3;
          else bit_idx <= bit_idx + 1'b1;
        end else begin
          cnt <= cnt + 1'b1;
        end
      end
      default: begin
        if (cnt >= BIT_TICKS - 1) begin
          data <= shreg;
          rcv <= 1'b1;
          busy <= 1'b0;
          state <= 2'd0;
        end else begin
          cnt <= cnt + 1'b1;
        end
      end
    endcase
  end
endmodule`,
  },

  // =========================================================================
  // 8. COLLECTION-JEDI (collection: 'Collection-Jedi')
  // =========================================================================
  {
    id: 'jedi_display_bit',
    name: 'jedi_display_bit',
    title: 'displayBit',
    subtitle: 'Collection-Jedi · 1-Bit 7-Segment Decoder',
    category: 'display-io',
    collection: 'Collection-Jedi',
    colorTheme: 'teal',
    symbolKey: 'seven_seg',
    description: '7-segment display decoder for 1-bit value (0 or 1) from FPGAwars/Collection-Jedi.',
    ports: [
      { id: 'i', name: 'i', direction: 'input', width: 1, type: 'bit' },
      { id: 'o', name: 'o[6:0]', direction: 'output', width: 7, type: 'bus' },
    ],
    parameters: [],
    resources: { luts: 4, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_display_bit (
  input  wire       i,
  output reg  [6:0] o
);
  always @(*) begin
    case (i)
      1'b0: o = 7'b111_1110;
      1'b1: o = 7'b011_0000;
      default: o = 7'b000_0000;
    endcase
  end
endmodule`,
  },
  {
    id: 'jedi_display_bit2',
    name: 'jedi_display_bit2',
    title: 'displayBit2',
    subtitle: 'Collection-Jedi · 2-Bit 7-Segment Decoder',
    category: 'display-io',
    collection: 'Collection-Jedi',
    colorTheme: 'teal',
    symbolKey: 'seven_seg',
    description: '7-segment display decoder for 2-bit values (0–3) from FPGAwars/Collection-Jedi.',
    ports: [
      { id: 'i', name: 'i[1:0]', direction: 'input', width: 2, type: 'bus' },
      { id: 'o', name: 'o[6:0]', direction: 'output', width: 7, type: 'bus' },
    ],
    parameters: [],
    resources: { luts: 6, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_display_bit2 (
  input  wire [1:0] i,
  output reg  [6:0] o
);
  always @(*) begin
    case (i)
      2'h0: o = 7'b111_1110;
      2'h1: o = 7'b011_0000;
      2'h2: o = 7'b110_1101;
      2'h3: o = 7'b111_1001;
      default: o = 7'b000_0000;
    endcase
  end
endmodule`,
  },
  {
    id: 'jedi_display_bit3',
    name: 'jedi_display_bit3',
    title: 'displayBit3',
    subtitle: 'Collection-Jedi · 3-Bit 7-Segment Decoder',
    category: 'display-io',
    collection: 'Collection-Jedi',
    colorTheme: 'teal',
    symbolKey: 'seven_seg',
    description: '7-segment display decoder for 3-bit octal values (0–7) from Collection-Jedi.',
    ports: [
      { id: 'i', name: 'i[2:0]', direction: 'input', width: 3, type: 'bus' },
      { id: 'o', name: 'o[6:0]', direction: 'output', width: 7, type: 'bus' },
    ],
    parameters: [],
    resources: { luts: 7, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_display_bit3 (
  input  wire [2:0] i,
  output reg  [6:0] o
);
  always @(*) begin
    case (i)
      3'h0: o = 7'b111_1110;
      3'h1: o = 7'b011_0000;
      3'h2: o = 7'b110_1101;
      3'h3: o = 7'b111_1001;
      3'h4: o = 7'b011_0011;
      3'h5: o = 7'b101_1011;
      3'h6: o = 7'b101_1111;
      3'h7: o = 7'b111_0000;
      default: o = 7'b000_0000;
    endcase
  end
endmodule`,
  },
  {
    id: 'jedi_display_dec',
    name: 'jedi_display_dec',
    title: 'displayDEC',
    subtitle: 'Collection-Jedi · Decimal 7-Segment (0–9)',
    category: 'display-io',
    collection: 'Collection-Jedi',
    colorTheme: 'teal',
    symbolKey: 'seven_seg',
    description: '4-bit BCD to 7-segment decoder (0–9, blank >=10) from Collection-Jedi.',
    ports: [
      { id: 'i', name: 'i[3:0]', direction: 'input', width: 4, type: 'bus' },
      { id: 'o', name: 'o[6:0]', direction: 'output', width: 7, type: 'bus' },
    ],
    parameters: [],
    resources: { luts: 8, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_display_dec (
  input  wire [3:0] i,
  output reg  [6:0] o
);
  always @(*) begin
    case (i)
      4'h0: o = 7'b111_1110;
      4'h1: o = 7'b011_0000;
      4'h2: o = 7'b110_1101;
      4'h3: o = 7'b111_1001;
      4'h4: o = 7'b011_0011;
      4'h5: o = 7'b101_1011;
      4'h6: o = 7'b101_1111;
      4'h7: o = 7'b111_0000;
      4'h8: o = 7'b111_1111;
      4'h9: o = 7'b111_1011;
      default: o = 7'b000_0000;
    endcase
  end
endmodule`,
  },
  {
    id: 'jedi_display_hex',
    name: 'jedi_display_hex',
    title: 'displayHEX',
    subtitle: 'Collection-Jedi · Hex 7-Segment (0–F)',
    category: 'display-io',
    collection: 'Collection-Jedi',
    colorTheme: 'teal',
    symbolKey: 'seven_seg',
    description: '4-bit Hexadecimal to 7-segment decoder (0–F) from Collection-Jedi.',
    ports: [
      { id: 'i', name: 'i[3:0]', direction: 'input', width: 4, type: 'bus' },
      { id: 'o', name: 'o[6:0]', direction: 'output', width: 7, type: 'bus' },
    ],
    parameters: [],
    resources: { luts: 8, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_display_hex (
  input  wire [3:0] i,
  output reg  [6:0] o
);
  always @(*) begin
    case (i)
      4'h0: o = 7'b111_1110;
      4'h1: o = 7'b011_0000;
      4'h2: o = 7'b110_1101;
      4'h3: o = 7'b111_1001;
      4'h4: o = 7'b011_0011;
      4'h5: o = 7'b101_1011;
      4'h6: o = 7'b101_1111;
      4'h7: o = 7'b111_0000;
      4'h8: o = 7'b111_1111;
      4'h9: o = 7'b111_1011;
      4'hA: o = 7'b111_0111;
      4'hB: o = 7'b001_1111;
      4'hC: o = 7'b100_1110;
      4'hD: o = 7'b011_1101;
      4'hE: o = 7'b100_1111;
      4'hF: o = 7'b100_0111;
      default: o = 7'b000_0000;
    endcase
  end
endmodule`,
  },
  {
    id: 'jedi_bin2bcd_comb',
    name: 'jedi_bin2bcd_comb',
    title: 'Bin2BCD-comb',
    subtitle: 'Collection-Jedi · 4-Bit Binary to 2-Digit BCD',
    category: 'dsp',
    collection: 'Collection-Jedi',
    colorTheme: 'gold',
    symbolKey: 'chip_logic',
    description: 'Combinational 4-bit binary to two BCD nibble converter (00–15) from Collection-Jedi.',
    ports: [
      { id: 'bin', name: 'bin[3:0]', direction: 'input', width: 4, type: 'bus' },
      { id: 'dig1', name: 'dig1[3:0]', direction: 'output', width: 4, type: 'bus' },
      { id: 'dig0', name: 'dig0[3:0]', direction: 'output', width: 4, type: 'bus' },
    ],
    parameters: [],
    resources: { luts: 6, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_bin2bcd_comb (
  input  wire [3:0] bin,
  output wire [3:0] dig1,
  output wire [3:0] dig0
);
  assign dig1 = (bin >= 4'd10) ? 4'd1 : 4'd0;
  assign dig0 = (bin >= 4'd10) ? (bin - 4'd10) : bin;
endmodule`,
  },
  {
    id: 'jedi_bin2bcd_seq',
    name: 'jedi_bin2bcd_seq',
    title: 'Bin2BCD-seq',
    subtitle: 'Collection-Jedi · 8-Bit Double-Dabble BCD',
    category: 'dsp',
    collection: 'Collection-Jedi',
    colorTheme: 'gold',
    symbolKey: 'chip_logic',
    description: '8-bit sequential Double-Dabble Binary-to-BCD converter (000–255) from Collection-Jedi.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'din', name: 'din[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'start', name: 'start', direction: 'input', width: 1, type: 'bit' },
      { id: 'dig2', name: 'dig2[3:0]', direction: 'output', width: 4, type: 'bus' },
      { id: 'dig1', name: 'dig1[3:0]', direction: 'output', width: 4, type: 'bus' },
      { id: 'dig0', name: 'dig0[3:0]', direction: 'output', width: 4, type: 'bus' },
      { id: 'busy', name: 'busy', direction: 'output', width: 1, type: 'bit' },
      { id: 'done', name: 'done', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 48, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_bin2bcd_seq (
  input  wire       clk,
  input  wire [7:0] din,
  input  wire       start,
  output reg  [3:0] dig2 = 4'd0,
  output reg  [3:0] dig1 = 4'd0,
  output reg  [3:0] dig0 = 4'd0,
  output reg        busy = 1'b0,
  output reg        done = 1'b0
);
  reg [19:0] shift_reg = 20'd0;
  reg [3:0]  bit_cnt = 4'd0;
  reg [19:0] next_sr;

  always @(*) begin
    next_sr = shift_reg;
    if (next_sr[11:8]  >= 4'd5) next_sr[11:8]  = next_sr[11:8]  + 4'd3;
    if (next_sr[15:12] >= 4'd5) next_sr[15:12] = next_sr[15:12] + 4'd3;
    if (next_sr[19:16] >= 4'd5) next_sr[19:16] = next_sr[19:16] + 4'd3;
    next_sr = {next_sr[18:0], 1'b0};
  end

  always @(posedge clk) begin
    done <= 1'b0;
    if (!busy) begin
      if (start) begin
        shift_reg <= {12'd0, din};
        bit_cnt <= 4'd0;
        busy <= 1'b1;
      end
    end else begin
      shift_reg <= next_sr;
      if (bit_cnt == 4'd7) begin
        dig2 <= next_sr[19:16];
        dig1 <= next_sr[15:12];
        dig0 <= next_sr[11:8];
        busy <= 1'b0;
        done <= 1'b1;
      end else begin
        bit_cnt <= bit_cnt + 1'b1;
      end
    end
  end
endmodule`,
  },
  {
    id: 'jedi_bcd_ascii',
    name: 'jedi_bcd_ascii',
    title: 'BCD-ASCII',
    subtitle: 'Collection-Jedi · 4-Bit BCD/Hex to ASCII Byte',
    category: 'dsp',
    collection: 'Collection-Jedi',
    colorTheme: 'gold',
    symbolKey: 'rom_table',
    description: 'Converts 4-bit BCD/Hex nibble (0..F) into 8-bit ASCII byte ("0".."9","A".."F").',
    ports: [
      { id: 'bcd', name: 'bcd[3:0]', direction: 'input', width: 4, type: 'bus' },
      { id: 'ascii', name: 'ascii[7:0]', direction: 'output', width: 8, type: 'bus' },
    ],
    parameters: [],
    resources: { luts: 6, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_bcd_ascii (
  input  wire [3:0] bcd,
  output wire [7:0] ascii
);
  assign ascii = (bcd < 4'd10) ? (8'h30 + {4'd0, bcd}) : (8'h41 + {4'd0, bcd - 4'd10});
endmodule`,
  },
  {
    id: 'jedi_i2c_start',
    name: 'jedi_i2c_start',
    title: 'i2c-start',
    subtitle: 'Collection-Jedi · I2C Start Condition Gen',
    category: 'networking',
    collection: 'Collection-Jedi',
    colorTheme: 'brown',
    symbolKey: 'i2c_tristate',
    description: 'Generates I2C START condition (SDA high->low while SCL high) with configurable hold T1.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'start', name: 'start', direction: 'input', width: 1, type: 'bit' },
      { id: 'sda', name: 'sda', direction: 'output', width: 1, type: 'bit' },
      { id: 'scl', name: 'scl', direction: 'output', width: 1, type: 'bit' },
      { id: 'done', name: 'done', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'T1', type: 'number', defaultValue: 25, description: 'Quarter-bit setup cycles' }],
    resources: { luts: 20, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_i2c_start #(
  parameter integer T1 = 25
) (
  input  wire clk,
  input  wire start,
  output reg  sda = 1'b1,
  output reg  scl = 1'b1,
  output reg  done = 1'b0
);
  reg [1:0] state = 2'd0;
  reg [15:0] cnt = 16'd0;
  always @(posedge clk) begin
    done <= 1'b0;
    case (state)
      2'd0: begin
        sda <= 1'b1; scl <= 1'b1; cnt <= 16'd0;
        if (start) state <= 2'd1;
      end
      2'd1: begin
        sda <= 1'b0; scl <= 1'b1;
        if (cnt >= T1 - 1) begin cnt <= 16'd0; state <= 2'd2; end
        else cnt <= cnt + 1'b1;
      end
      2'd2: begin
        sda <= 1'b0; scl <= 1'b0;
        if (cnt >= T1 - 1) begin done <= 1'b1; state <= 2'd0; end
        else cnt <= cnt + 1'b1;
      end
      default: state <= 2'd0;
    endcase
  end
endmodule`,
  },
  {
    id: 'jedi_i2c_stop',
    name: 'jedi_i2c_stop',
    title: 'i2c-stop',
    subtitle: 'Collection-Jedi · I2C Stop Condition Gen',
    category: 'networking',
    collection: 'Collection-Jedi',
    colorTheme: 'brown',
    symbolKey: 'i2c_tristate',
    description: 'Generates I2C STOP condition (SDA low->high while SCL high) from Collection-Jedi.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'start', name: 'start', direction: 'input', width: 1, type: 'bit' },
      { id: 'sda', name: 'sda', direction: 'output', width: 1, type: 'bit' },
      { id: 'scl', name: 'scl', direction: 'output', width: 1, type: 'bit' },
      { id: 'done', name: 'done', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [
      { name: 'T2', type: 'number', defaultValue: 25, description: 'SCL rise setup cycles' },
      { name: 'T3', type: 'number', defaultValue: 50, description: 'Bus free hold cycles' },
    ],
    resources: { luts: 22, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_i2c_stop #(
  parameter integer T2 = 25,
  parameter integer T3 = 50
) (
  input  wire clk,
  input  wire start,
  output reg  sda = 1'b1,
  output reg  scl = 1'b1,
  output reg  done = 1'b0
);
  reg [1:0] state = 2'd0;
  reg [15:0] cnt = 16'd0;
  always @(posedge clk) begin
    done <= 1'b0;
    case (state)
      2'd0: begin
        cnt <= 16'd0;
        if (start) begin sda <= 1'b0; scl <= 1'b0; state <= 2'd1; end
      end
      2'd1: begin
        scl <= 1'b1; sda <= 1'b0;
        if (cnt >= T2 - 1) begin cnt <= 16'd0; state <= 2'd2; end
        else cnt <= cnt + 1'b1;
      end
      2'd2: begin
        scl <= 1'b1; sda <= 1'b1;
        if (cnt >= T3 - 1) begin done <= 1'b1; state <= 2'd0; end
        else cnt <= cnt + 1'b1;
      end
      default: state <= 2'd0;
    endcase
  end
endmodule`,
  },
  {
    id: 'jedi_i2c_io',
    name: 'jedi_i2c_io',
    title: 'i2c-io',
    subtitle: 'Collection-Jedi · I2C Bit Slot & OE Sequencer',
    category: 'networking',
    collection: 'Collection-Jedi',
    colorTheme: 'brown',
    symbolKey: 'i2c_tristate',
    description: '9-bit I2C byte+ACK slot counter generating ACK sample window win, b9, and SDA output-enable oe.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'bitclk', name: 'bitclk', direction: 'input', width: 1, type: 'bit' },
      { id: 'rs', name: 'rs', direction: 'input', width: 1, type: 'bit' },
      { id: 'start', name: 'start', direction: 'input', width: 1, type: 'bit' },
      { id: 'win', name: 'win', direction: 'output', width: 1, type: 'bit' },
      { id: 'b9', name: 'b9', direction: 'output', width: 1, type: 'bit' },
      { id: 'oe', name: 'oe', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [
      {
        name: 'NBITS',
        type: 'number',
        defaultValue: 9,
        description: 'Bits per transaction (8 data + 1 ACK)',
        options: ['8', '9'],
        optionLabels: {
          '8': '8 bits (Data only)',
          '9': '9 bits (8 Data + 1 ACK · Default)',
        },
      },
    ],
    resources: { luts: 12, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_i2c_io #(
  parameter integer NBITS = 9
) (
  input  wire clk,
  input  wire bitclk,
  input  wire rs,
  input  wire start,
  output wire win,
  output wire b9,
  output wire oe
);
  reg [3:0] cnt = 4'd0;
  reg active = 1'b0;
  always @(posedge clk) begin
    if (start) begin
      cnt <= 4'd0;
      active <= 1'b1;
    end else if (active && bitclk) begin
      if (cnt >= NBITS - 1) active <= 1'b0;
      else cnt <= cnt + 1'b1;
    end
  end
  assign b9 = active & (cnt == NBITS - 1);
  assign win = b9 & ~rs;
  assign oe = active & ((cnt < NBITS - 1) ? ~rs : rs);
endmodule`,
  },
  {
    id: 'jedi_i2c_nak',
    name: 'jedi_i2c_nak',
    title: 'i2c-nak',
    subtitle: 'Collection-Jedi · I2C ACK/NAK Latch',
    category: 'networking',
    collection: 'Collection-Jedi',
    colorTheme: 'brown',
    symbolKey: 'i2c_tristate',
    description: 'Latches I2C NAK error when slave fails to pull SDA low during the 9th ACK bit.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'sda_in', name: 'sda_in', direction: 'input', width: 1, type: 'bit' },
      { id: 'win', name: 'win', direction: 'input', width: 1, type: 'bit' },
      { id: 'rs', name: 'rs', direction: 'input', width: 1, type: 'bit' },
      { id: 'rst', name: 'rst', direction: 'input', width: 1, type: 'reset' },
      { id: 'nak', name: 'nak', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 3, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_i2c_nak (
  input  wire clk,
  input  wire sda_in,
  input  wire win,
  input  wire rs,
  input  wire rst,
  output reg  nak = 1'b0
);
  always @(posedge clk) begin
    if (rst) nak <= 1'b0;
    else if (win && !rs && sda_in) nak <= 1'b1;
  end
endmodule`,
  },
  {
    id: 'jedi_i2c_data',
    name: 'jedi_i2c_data',
    title: 'i2c-data',
    subtitle: 'Collection-Jedi · I2C Byte Shifter & Bit Clock',
    category: 'networking',
    collection: 'Collection-Jedi',
    colorTheme: 'brown',
    symbolKey: 'i2c_tristate',
    description: 'I2C 9-cycle byte serializer/deserializer with SCL generator from Collection-Jedi.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'sda_in', name: 'sda_in', direction: 'input', width: 1, type: 'bit' },
      { id: 'data', name: 'data[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'start', name: 'start', direction: 'input', width: 1, type: 'bit' },
      { id: 'sda', name: 'sda', direction: 'output', width: 1, type: 'bit' },
      { id: 'scl', name: 'scl', direction: 'output', width: 1, type: 'bit' },
      { id: 'bitclk', name: 'bitclk', direction: 'output', width: 1, type: 'bit' },
      { id: 'rx_data', name: 'rx_data[7:0]', direction: 'output', width: 8, type: 'bus' },
      { id: 'done', name: 'done', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'T_TICS', type: 'number', defaultValue: 62, description: 'Quarter-SCL period ticks (250 ticks = 100kHz @ 25MHz)' }],
    resources: { luts: 38, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_i2c_data #(
  parameter integer T_TICS = 62
) (
  input  wire       clk,
  input  wire       sda_in,
  input  wire [7:0] data,
  input  wire       start,
  output reg        sda = 1'b1,
  output reg        scl = 1'b0,
  output reg        bitclk = 1'b0,
  output reg  [7:0] rx_data = 8'd0,
  output reg        done = 1'b0
);
  reg [1:0]  phase = 2'd0;
  reg [3:0]  bit_cnt = 4'd0;
  reg [8:0]  tx_sr = 9'h1FF;
  reg [15:0] tcnt = 16'd0;
  reg        active = 1'b0;

  always @(posedge clk) begin
    bitclk <= 1'b0;
    done <= 1'b0;
    if (!active) begin
      if (start) begin
        tx_sr <= {data, 1'b1};
        bit_cnt <= 4'd0;
        phase <= 2'd0;
        tcnt <= 16'd0;
        active <= 1'b1;
      end
    end else if (tcnt >= T_TICS - 1) begin
      tcnt <= 16'd0;
      case (phase)
        2'd0: begin sda <= tx_sr[8]; scl <= 1'b0; phase <= 2'd1; end
        2'd1: begin scl <= 1'b1; phase <= 2'd2; end
        2'd2: begin
          if (bit_cnt < 4'd8) rx_data <= {rx_data[6:0], sda_in};
          bitclk <= 1'b1;
          phase <= 2'd3;
        end
        default: begin
          scl <= 1'b0;
          tx_sr <= {tx_sr[7:0], 1'b1};
          if (bit_cnt == 4'd8) begin
            active <= 1'b0;
            done <= 1'b1;
          end else begin
            bit_cnt <= bit_cnt + 1'b1;
            phase <= 2'd0;
          end
        end
      endcase
    end else begin
      tcnt <= tcnt + 1'b1;
    end
  end
endmodule`,
  },
  {
    id: 'jedi_i2c',
    name: 'jedi_i2c',
    title: 'i2c (Full Controller)',
    subtitle: 'Collection-Jedi · Register Read/Write Master',
    category: 'networking',
    collection: 'Collection-Jedi',
    colorTheme: 'brown',
    symbolKey: 'i2c_tristate',
    description: 'Complete I2C register read/write master with open-drain SDA line, ACK check, and op selector.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'sda', name: 'sda', direction: 'inout', width: 1, type: 'bit' },
      { id: 'rst_nak', name: 'rst_nak', direction: 'input', width: 1, type: 'reset' },
      { id: 'addr', name: 'addr[6:0]', direction: 'input', width: 7, type: 'bus' },
      { id: 'reg_addr', name: 'reg_addr[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'val_in', name: 'val_in[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'op', name: 'op[1:0]', direction: 'input', width: 2, type: 'bus' },
      { id: 'exec', name: 'exec', direction: 'input', width: 1, type: 'bit' },
      { id: 'scl', name: 'scl', direction: 'output', width: 1, type: 'bit' },
      { id: 'nak', name: 'nak', direction: 'output', width: 1, type: 'bit' },
      { id: 'data', name: 'data[7:0]', direction: 'output', width: 8, type: 'bus' },
      { id: 'rcv', name: 'rcv', direction: 'output', width: 1, type: 'bit' },
      { id: 'done', name: 'done', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [
      {
        name: 'CLK_HZ',
        type: 'number',
        defaultValue: 25000000,
        description: 'System clock frequency (Hz)',
        options: ['12000000', '25000000', '50000000', '100000000'],
        optionLabels: {
          '12000000': '12 MHz',
          '25000000': '25 MHz (Colorlight Y1 · Default)',
          '50000000': '50 MHz',
          '100000000': '100 MHz',
        },
      },
      {
        name: 'I2C_HZ',
        type: 'number',
        defaultValue: 100000,
        description: 'Target I2C bus frequency (Hz)',
        options: ['100000', '400000', '1000000'],
        optionLabels: {
          '100000': '100 kHz (Standard Mode · Default)',
          '400000': '400 kHz (Fast Mode)',
          '1000000': '1 MHz (Fast Mode+)',
        },
      },
    ],
    resources: { luts: 118, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_i2c #(
  parameter integer CLK_HZ = 25000000,
  parameter integer I2C_HZ = 100000
) (
  input  wire       clk,
  inout  wire       sda,
  input  wire       rst_nak,
  input  wire [6:0] addr,
  input  wire [7:0] reg_addr,
  input  wire [7:0] val_in,
  input  wire [1:0] op,
  input  wire       exec,
  output reg        scl = 1'b1,
  output reg        nak = 1'b0,
  output reg  [7:0] data = 8'd0,
  output reg        rcv = 1'b0,
  output reg        done = 1'b0
);
  localparam integer QTR = (CLK_HZ / (I2C_HZ * 4));
  reg sda_out = 1'b1;
  reg sda_oe  = 1'b0;
  assign sda = sda_oe ? sda_out : 1'bZ;

  reg [2:0]  st = 3'd0;
  reg [1:0]  ph = 2'd0;
  reg [3:0]  bitn = 4'd0;
  reg [15:0] tcnt = 16'd0;
  reg [7:0]  txb = 8'd0;
  reg [7:0]  rxb = 8'd0;
  reg [1:0]  byte_idx = 2'd0;
  reg        is_read = 1'b0;

  always @(posedge clk) begin
    done <= 1'b0;
    rcv <= 1'b0;
    if (rst_nak) nak <= 1'b0;

    case (st)
      3'd0: begin
        scl <= 1'b1; sda_oe <= 1'b0; sda_out <= 1'b1;
        if (exec) begin
          is_read <= op[0];
          byte_idx <= 2'd0;
          tcnt <= 16'd0;
          st <= 3'd1;
        end
      end
      3'd1: begin // START
        sda_oe <= 1'b1; sda_out <= 1'b0; scl <= 1'b1;
        if (tcnt >= QTR - 1) begin
          tcnt <= 16'd0; scl <= 1'b0;
          txb <= {addr, 1'b0};
          bitn <= 4'd0; ph <= 2'd0; st <= 3'd2;
        end else tcnt <= tcnt + 1'b1;
      end
      3'd2: begin // BYTE XFER + ACK
        if (tcnt >= QTR - 1) begin
          tcnt <= 16'd0;
          if (ph == 2'd0) begin
            if (bitn < 4'd8) begin sda_oe <= 1'b1; sda_out <= txb[7 - bitn]; end
            else begin sda_oe <= is_read && (byte_idx == 2'd2); sda_out <= 1'b1; end
            scl <= 1'b0; ph <= 2'd1;
          end else if (ph == 2'd1) begin
            scl <= 1'b1; ph <= 2'd2;
          end else if (ph == 2'd2) begin
            if (bitn < 4'd8) rxb[7 - bitn] <= sda;
            else if (sda && !(is_read && byte_idx == 2'd2)) nak <= 1'b1;
            ph <= 2'd3;
          end else begin
            scl <= 1'b0; ph <= 2'd0;
            if (bitn == 4'd8) begin
              if (byte_idx == 2'd0) begin
                txb <= reg_addr; byte_idx <= 2'd1; bitn <= 4'd0;
              end else if (byte_idx == 2'd1) begin
                if (is_read) begin txb <= {addr, 1'b1}; byte_idx <= 2'd2; bitn <= 4'd0; end
                else begin txb <= val_in; byte_idx <= 2'd2; bitn <= 4'd0; end
              end else begin
                if (is_read) begin data <= rxb; rcv <= 1'b1; end
                st <= 3'd3;
              end
            end else bitn <= bitn + 1'b1;
          end
        end else tcnt <= tcnt + 1'b1;
      end
      default: begin // STOP
        sda_oe <= 1'b1; sda_out <= 1'b0;
        if (tcnt >= QTR - 1) begin
          scl <= 1'b1; sda_out <= 1'b1; sda_oe <= 1'b0;
          done <= 1'b1; st <= 3'd0;
        end else tcnt <= tcnt + 1'b1;
      end
    endcase
  end
endmodule`,
  },
  {
    id: 'jedi_i2c_write',
    name: 'jedi_i2c_write',
    title: 'I2C_write',
    subtitle: 'Collection-Jedi · Single-Byte I2C Master Write',
    category: 'networking',
    collection: 'Collection-Jedi',
    colorTheme: 'brown',
    symbolKey: 'i2c_tristate',
    description: 'Compact 1-byte I2C write-only controller targeting parameterized 7-bit Address.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'd', name: 'd[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'start', name: 'start', direction: 'input', width: 1, type: 'bit' },
      { id: 'SDA', name: 'SDA', direction: 'output', width: 1, type: 'bit' },
      { id: 'SCL', name: 'SCL', direction: 'output', width: 1, type: 'bit' },
      { id: 'done_o', name: 'done_o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [
      {
        name: 'CLK_HZ',
        type: 'number',
        defaultValue: 25000000,
        description: 'Input clock (Hz)',
        options: ['12000000', '25000000', '50000000', '100000000'],
        optionLabels: {
          '12000000': '12 MHz',
          '25000000': '25 MHz (Colorlight Y1 · Default)',
          '50000000': '50 MHz',
          '100000000': '100 MHz',
        },
      },
      {
        name: 'FREQ',
        type: 'number',
        defaultValue: 100000,
        description: 'I2C SCL frequency (Hz)',
        options: ['100000', '400000', '1000000'],
        optionLabels: {
          '100000': '100 kHz (Standard Mode · Default)',
          '400000': '400 kHz (Fast Mode)',
          '1000000': '1 MHz (Fast Mode+)',
        },
      },
      { name: 'ADDRESS', type: 'number', defaultValue: 39, description: '7-bit I2C slave address (e.g. 0x27=39)' },
    ],
    resources: { luts: 64, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_i2c_write #(
  parameter integer CLK_HZ = 25000000,
  parameter integer FREQ = 100000,
  parameter integer ADDRESS = 39
) (
  input  wire       clk,
  input  wire [7:0] d,
  input  wire       start,
  output reg        SDA = 1'b1,
  output reg        SCL = 1'b1,
  output reg        done_o = 1'b0
);
  localparam integer QTR = (CLK_HZ / (FREQ * 4));
  reg [1:0]  st = 2'd0;
  reg [1:0]  ph = 2'd0;
  reg [4:0]  bitn = 5'd0;
  reg [15:0] tcnt = 16'd0;
  reg [17:0] frame = 18'h3FFFF;

  always @(posedge clk) begin
    done_o <= 1'b0;
    case (st)
      2'd0: begin
        SDA <= 1'b1; SCL <= 1'b1;
        if (start) begin
          frame <= {ADDRESS[6:0], 1'b0, 1'b1, d, 1'b1};
          bitn <= 5'd0; ph <= 2'd0; tcnt <= 16'd0;
          st <= 2'd1;
        end
      end
      2'd1: begin // START
        SDA <= 1'b0; SCL <= 1'b1;
        if (tcnt >= QTR - 1) begin tcnt <= 16'd0; SCL <= 1'b0; st <= 2'd2; end
        else tcnt <= tcnt + 1'b1;
      end
      2'd2: begin
        if (tcnt >= QTR - 1) begin
          tcnt <= 16'd0;
          if (ph == 2'd0) begin SDA <= frame[17]; SCL <= 1'b0; ph <= 2'd1; end
          else if (ph == 2'd1) begin SCL <= 1'b1; ph <= 2'd2; end
          else if (ph == 2'd2) begin ph <= 2'd3; end
          else begin
            SCL <= 1'b0; ph <= 2'd0;
            frame <= {frame[16:0], 1'b1};
            if (bitn == 5'd17) st <= 2'd3;
            else bitn <= bitn + 1'b1;
          end
        end else tcnt <= tcnt + 1'b1;
      end
      default: begin // STOP
        SDA <= 1'b0; SCL <= 1'b1;
        if (tcnt >= QTR - 1) begin
          SDA <= 1'b1; done_o <= 1'b1; st <= 2'd0;
        end else tcnt <= tcnt + 1'b1;
      end
    endcase
  end
endmodule`,
  },
  {
    id: 'jedi_i2c_only_write',
    name: 'jedi_i2c_only_write',
    title: 'I2C_only_write',
    subtitle: 'Collection-Jedi · Dynamic-Addr I2C Writer',
    category: 'networking',
    collection: 'Collection-Jedi',
    colorTheme: 'brown',
    symbolKey: 'i2c_tristate',
    description: 'Lightweight write-only I2C master with runtime 7-bit address port and busy indicator.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'addr', name: 'addr[6:0]', direction: 'input', width: 7, type: 'bus' },
      { id: 'd', name: 'd[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'start', name: 'start', direction: 'input', width: 1, type: 'bit' },
      { id: 'SDA', name: 'SDA', direction: 'output', width: 1, type: 'bit' },
      { id: 'SCL', name: 'SCL', direction: 'output', width: 1, type: 'bit' },
      { id: 'busy', name: 'busy', direction: 'output', width: 1, type: 'bit' },
      { id: 'done_o', name: 'done_o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [
      {
        name: 'CLK_HZ',
        type: 'number',
        defaultValue: 25000000,
        description: 'Input clock (Hz)',
        options: ['12000000', '25000000', '50000000', '100000000'],
        optionLabels: {
          '12000000': '12 MHz',
          '25000000': '25 MHz (Colorlight Y1 · Default)',
          '50000000': '50 MHz',
          '100000000': '100 MHz',
        },
      },
      {
        name: 'FREQ',
        type: 'number',
        defaultValue: 100000,
        description: 'I2C SCL frequency (Hz)',
        options: ['100000', '400000', '1000000'],
        optionLabels: {
          '100000': '100 kHz (Standard Mode · Default)',
          '400000': '400 kHz (Fast Mode)',
          '1000000': '1 MHz (Fast Mode+)',
        },
      },
    ],
    resources: { luts: 68, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_i2c_only_write #(
  parameter integer CLK_HZ = 25000000,
  parameter integer FREQ = 100000
) (
  input  wire       clk,
  input  wire [6:0] addr,
  input  wire [7:0] d,
  input  wire       start,
  output reg        SDA = 1'b1,
  output reg        SCL = 1'b1,
  output reg        busy = 1'b0,
  output reg        done_o = 1'b0
);
  localparam integer QTR = (CLK_HZ / (FREQ * 4));
  reg [1:0]  st = 2'd0;
  reg [1:0]  ph = 2'd0;
  reg [4:0]  bitn = 5'd0;
  reg [15:0] tcnt = 16'd0;
  reg [17:0] frame = 18'h3FFFF;

  always @(posedge clk) begin
    done_o <= 1'b0;
    case (st)
      2'd0: begin
        SDA <= 1'b1; SCL <= 1'b1; busy <= 1'b0;
        if (start) begin
          frame <= {addr, 1'b0, 1'b1, d, 1'b1};
          bitn <= 5'd0; ph <= 2'd0; tcnt <= 16'd0;
          busy <= 1'b1; st <= 2'd1;
        end
      end
      2'd1: begin
        SDA <= 1'b0; SCL <= 1'b1;
        if (tcnt >= QTR - 1) begin tcnt <= 16'd0; SCL <= 1'b0; st <= 2'd2; end
        else tcnt <= tcnt + 1'b1;
      end
      2'd2: begin
        if (tcnt >= QTR - 1) begin
          tcnt <= 16'd0;
          if (ph == 2'd0) begin SDA <= frame[17]; SCL <= 1'b0; ph <= 2'd1; end
          else if (ph == 2'd1) begin SCL <= 1'b1; ph <= 2'd2; end
          else if (ph == 2'd2) begin ph <= 2'd3; end
          else begin
            SCL <= 1'b0; ph <= 2'd0;
            frame <= {frame[16:0], 1'b1};
            if (bitn == 5'd17) st <= 2'd3;
            else bitn <= bitn + 1'b1;
          end
        end else tcnt <= tcnt + 1'b1;
      end
      default: begin
        SDA <= 1'b0; SCL <= 1'b1;
        if (tcnt >= QTR - 1) begin
          SDA <= 1'b1; busy <= 1'b0; done_o <= 1'b1; st <= 2'd0;
        end else tcnt <= tcnt + 1'b1;
      end
    endcase
  end
endmodule`,
  },
  {
    id: 'jedi_spi_master_2mhz',
    name: 'jedi_spi_master_2mhz',
    title: 'spi-master-mode0-2MHZ',
    subtitle: 'Collection-Jedi · 2MHz Mode-0 SPI Master',
    category: 'networking',
    collection: 'Collection-Jedi',
    colorTheme: 'brown',
    symbolKey: 'spi_lines',
    description: 'Single-byte SPI Mode 0 (CPOL=0, CPHA=0) full-duplex master from Collection-Jedi.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'MISO', name: 'MISO', direction: 'input', width: 1, type: 'bit' },
      { id: 'din', name: 'din[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'start', name: 'start', direction: 'input', width: 1, type: 'bit' },
      { id: 'MOSI', name: 'MOSI', direction: 'output', width: 1, type: 'bit' },
      { id: 'SCLK', name: 'SCLK', direction: 'output', width: 1, type: 'clock' },
      { id: 'SS', name: 'SS', direction: 'output', width: 1, type: 'bit' },
      { id: 'dout', name: 'dout[7:0]', direction: 'output', width: 8, type: 'bus' },
      { id: 'busy', name: 'busy', direction: 'output', width: 1, type: 'bit' },
      { id: 'done', name: 'done', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'HALF_DIV', type: 'number', defaultValue: 6, description: 'Half-SCLK clock ticks (6 -> 2.08MHz @ 25MHz)' }],
    resources: { luts: 42, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_spi_master_2mhz #(
  parameter integer HALF_DIV = 6
) (
  input  wire       clk,
  input  wire       MISO,
  input  wire [7:0] din,
  input  wire       start,
  output reg        MOSI = 1'b0,
  output reg        SCLK = 1'b0,
  output reg        SS = 1'b1,
  output reg  [7:0] dout = 8'd0,
  output reg        busy = 1'b0,
  output reg        done = 1'b0
);
  reg [7:0] sh_tx = 8'd0;
  reg [7:0] sh_rx = 8'd0;
  reg [3:0] bit_cnt = 4'd0;
  reg [7:0] div_cnt = 8'd0;

  always @(posedge clk) begin
    done <= 1'b0;
    if (!busy) begin
      SCLK <= 1'b0;
      SS <= 1'b1;
      if (start) begin
        sh_tx <= din;
        MOSI <= din[7];
        SS <= 1'b0;
        busy <= 1'b1;
        bit_cnt <= 4'd0;
        div_cnt <= 8'd0;
      end
    end else if (div_cnt >= HALF_DIV - 1) begin
      div_cnt <= 8'd0;
      if (!SCLK) begin
        SCLK <= 1'b1;
        sh_rx <= {sh_rx[6:0], MISO};
      end else begin
        SCLK <= 1'b0;
        if (bit_cnt == 4'd7) begin
          dout <= sh_rx;
          SS <= 1'b1;
          busy <= 1'b0;
          done <= 1'b1;
        end else begin
          bit_cnt <= bit_cnt + 1'b1;
          sh_tx <= {sh_tx[6:0], 1'b0};
          MOSI <= sh_tx[6];
        end
      end
    end else begin
      div_cnt <= div_cnt + 1'b1;
    end
  end
endmodule`,
  },
  {
    id: 'jedi_spi_master_multibytes',
    name: 'jedi_spi_master_multibytes',
    title: 'SPI_Master_Multibytes',
    subtitle: 'Collection-Jedi · Multi-Byte Streaming SPI',
    category: 'networking',
    collection: 'Collection-Jedi',
    colorTheme: 'brown',
    symbolKey: 'spi_lines',
    description: 'Continuous multi-byte SPI master asserting cs low across frames until stop=1.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'di', name: 'di[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'start', name: 'start', direction: 'input', width: 1, type: 'bit' },
      { id: 'stop', name: 'stop', direction: 'input', width: 1, type: 'bit' },
      { id: 'miso', name: 'miso', direction: 'input', width: 1, type: 'bit' },
      { id: 'mode', name: 'mode', direction: 'input', width: 1, type: 'bit' },
      { id: 'dout', name: 'dout[7:0]', direction: 'output', width: 8, type: 'bus' },
      { id: 'cs', name: 'cs', direction: 'output', width: 1, type: 'bit' },
      { id: 'sck', name: 'sck', direction: 'output', width: 1, type: 'clock' },
      { id: 'mosi', name: 'mosi', direction: 'output', width: 1, type: 'bit' },
      { id: 'next', name: 'next', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'HALF_DIV', type: 'number', defaultValue: 6, description: 'Half-SCK divider' }],
    resources: { luts: 48, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_spi_master_multibytes #(
  parameter integer HALF_DIV = 6
) (
  input  wire       clk,
  input  wire [7:0] di,
  input  wire       start,
  input  wire       stop,
  input  wire       miso,
  input  wire       mode,
  output reg  [7:0] dout = 8'd0,
  output reg        cs = 1'b1,
  output wire       sck,
  output reg        mosi = 1'b0,
  output reg        next = 1'b0
);
  reg raw_clk = 1'b0;
  assign sck = mode ^ raw_clk;
  reg active = 1'b0;
  reg [7:0] tx_sr = 8'd0;
  reg [7:0] rx_sr = 8'd0;
  reg [2:0] bitn = 3'd0;
  reg [7:0] divc = 8'd0;

  always @(posedge clk) begin
    next <= 1'b0;
    if (stop) begin
      active <= 1'b0; cs <= 1'b1; raw_clk <= 1'b0;
    end else if (!active) begin
      raw_clk <= 1'b0; cs <= 1'b1;
      if (start) begin
        cs <= 1'b0; active <= 1'b1;
        tx_sr <= di; mosi <= di[7];
        bitn <= 3'd0; divc <= 8'd0;
      end
    end else if (divc >= HALF_DIV - 1) begin
      divc <= 8'd0;
      if (!raw_clk) begin
        raw_clk <= 1'b1;
        rx_sr <= {rx_sr[6:0], miso};
      end else begin
        raw_clk <= 1'b0;
        if (bitn == 3'd7) begin
          dout <= rx_sr;
          next <= 1'b1;
          tx_sr <= di;
          mosi <= di[7];
          bitn <= 3'd0;
        end else begin
          bitn <= bitn + 1'b1;
          tx_sr <= {tx_sr[6:0], 1'b0};
          mosi <= tx_sr[6];
        end
      end
    end else divc <= divc + 1'b1;
  end
endmodule`,
  },
  {
    id: 'jedi_spi_slave_unit',
    name: 'jedi_spi_slave_unit',
    title: 'SPI-slave-unit',
    subtitle: 'Collection-Jedi · Synchronized SPI Slave',
    category: 'networking',
    collection: 'Collection-Jedi',
    colorTheme: 'brown',
    symbolKey: 'spi_lines',
    description: 'Oversampled SPI Mode 0 slave peripheral with double-FF synchronization and byte rcv strobe.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'MOSI', name: 'MOSI', direction: 'input', width: 1, type: 'bit' },
      { id: 'SCLK', name: 'SCLK', direction: 'input', width: 1, type: 'clock' },
      { id: 'SS', name: 'SS', direction: 'input', width: 1, type: 'bit' },
      { id: 'din', name: 'din[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'load', name: 'load', direction: 'input', width: 1, type: 'bit' },
      { id: 'MISO', name: 'MISO', direction: 'output', width: 1, type: 'bit' },
      { id: 'ss_sync', name: 'ss_sync', direction: 'output', width: 1, type: 'bit' },
      { id: 'dout', name: 'dout[7:0]', direction: 'output', width: 8, type: 'bus' },
      { id: 'rcv', name: 'rcv', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 46, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_spi_slave_unit (
  input  wire       clk,
  input  wire       MOSI,
  input  wire       SCLK,
  input  wire       SS,
  input  wire [7:0] din,
  input  wire       load,
  output wire       MISO,
  output wire       ss_sync,
  output reg  [7:0] dout = 8'd0,
  output reg        rcv = 1'b0
);
  reg [2:0] sck_r = 3'd0, ss_r = 3'b111;
  reg [1:0] mosi_r = 2'd0;
  reg [2:0] bit_cnt = 3'd0;
  reg [7:0] rx_sr = 8'd0;
  reg [7:0] tx_sr = 8'd0;

  wire sck_rise = (sck_r[2:1] == 2'b01);
  wire sck_fall = (sck_r[2:1] == 2'b10);
  assign ss_sync = ss_r[1];
  assign MISO = (!ss_sync) ? tx_sr[7] : 1'b0;

  always @(posedge clk) begin
    sck_r <= {sck_r[1:0], SCLK};
    ss_r  <= {ss_r[1:0], SS};
    mosi_r <= {mosi_r[0], MOSI};
    rcv <= 1'b0;

    if (load) tx_sr <= din;

    if (ss_sync) begin
      bit_cnt <= 3'd0;
    end else begin
      if (sck_rise) begin
        rx_sr <= {rx_sr[6:0], mosi_r[1]};
        if (bit_cnt == 3'd7) begin
          dout <= {rx_sr[6:0], mosi_r[1]};
          rcv <= 1'b1;
          bit_cnt <= 3'd0;
        end else begin
          bit_cnt <= bit_cnt + 1'b1;
        end
      end
      if (sck_fall) begin
        tx_sr <= {tx_sr[6:0], 1'b0};
      end
    end
  end
endmodule`,
  },
  {
    id: 'jedi_pwm',
    name: 'jedi_pwm',
    title: 'pwm (8-Bit)',
    subtitle: 'Collection-Jedi · Glitch-Free 8-Bit PWM',
    category: 'display-io',
    collection: 'Collection-Jedi',
    colorTheme: 'teal',
    symbolKey: 'pwm_waves',
    description: '8-bit glitch-free buffered PWM generator with configurable prescaler bits P.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'w', name: 'w[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'write', name: 'write', direction: 'input', width: 1, type: 'bit' },
      { id: 'pwm', name: 'pwm', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [
      {
        name: 'P',
        type: 'number',
        defaultValue: 0,
        description: 'Prescaler extension bits (0=fastest)',
        options: ['0', '1', '2', '3', '4', '6', '8'],
        optionLabels: {
          '0': '0 bits (Fastest · Default)',
          '2': '2 bits (÷4)',
          '4': '4 bits (÷16)',
          '6': '6 bits (÷64)',
          '8': '8 bits (÷256)',
        },
      },
    ],
    resources: { luts: 28, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_pwm #(
  parameter integer P = 0
) (
  input  wire       clk,
  input  wire [7:0] w,
  input  wire       write,
  output reg        pwm = 1'b0
);
  localparam integer C = 8 + P;
  reg [C-1:0] counter = {C{1'b0}};
  reg [7:0] reg_buf = 8'd0;
  reg [7:0] reg_w   = 8'd0;
  reg prev_msb = 1'b0;

  always @(posedge clk) begin
    counter <= counter + 1'b1;
    prev_msb <= counter[C-1];
    if (write) reg_buf <= w;
    if (prev_msb && !counter[C-1]) reg_w <= reg_buf;
    pwm <= (counter[C-1:C-8] < reg_w);
  end
endmodule`,
  },
  {
    id: 'jedi_pwm_92hz',
    name: 'jedi_pwm_92hz',
    title: 'pwm-92Hz',
    subtitle: 'Collection-Jedi · ~92 Hz 8-Bit LED Dimmer',
    category: 'display-io',
    collection: 'Collection-Jedi',
    colorTheme: 'teal',
    symbolKey: 'pwm_waves',
    description: 'Flicker-free ~92–95 Hz 8-bit LED brightness PWM controller (18-bit @ 25 MHz).',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'w', name: 'w[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'write', name: 'write', direction: 'input', width: 1, type: 'bit' },
      { id: 'pwm', name: 'pwm', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 28, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_pwm_92hz (
  input  wire       clk,
  input  wire [7:0] w,
  input  wire       write,
  output reg        pwm = 1'b0
);
  reg [17:0] counter = 18'd0;
  reg [7:0]  duty = 8'd0;
  always @(posedge clk) begin
    counter <= counter + 1'b1;
    if (write) duty <= w;
    pwm <= (counter[17:10] < duty);
  end
endmodule`,
  },
  {
    id: 'jedi_pwm_100hz',
    name: 'jedi_pwm_100hz',
    title: 'pwm-100Hz',
    subtitle: 'Collection-Jedi · 100 Hz Synchronized PWM',
    category: 'display-io',
    collection: 'Collection-Jedi',
    colorTheme: 'teal',
    symbolKey: 'pwm_waves',
    description: '100 Hz 8-bit synchronized PWM generator with double-buffered duty register.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'w', name: 'w[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'write', name: 'write', direction: 'input', width: 1, type: 'bit' },
      { id: 'pwm', name: 'pwm', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [
      {
        name: 'CLK_HZ',
        type: 'number',
        defaultValue: 25000000,
        description: 'System clock frequency (Hz)',
        options: ['12000000', '25000000', '50000000', '100000000'],
        optionLabels: {
          '12000000': '12 MHz',
          '25000000': '25 MHz (Colorlight Y1 · Default)',
          '50000000': '50 MHz',
          '100000000': '100 MHz',
        },
      },
    ],
    resources: { luts: 32, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_pwm_100hz #(
  parameter integer CLK_HZ = 25000000
) (
  input  wire       clk,
  input  wire [7:0] w,
  input  wire       write,
  output reg        pwm = 1'b0
);
  localparam integer SUB_DIV = (CLK_HZ / 25600);
  reg [15:0] sub = 16'd0;
  reg [7:0]  step = 8'd0;
  reg [7:0]  buf_w = 8'd0;
  reg [7:0]  act_w = 8'd0;

  always @(posedge clk) begin
    if (write) buf_w <= w;
    if (sub >= SUB_DIV - 1) begin
      sub <= 16'd0;
      step <= step + 1'b1;
      if (step == 8'hFF) act_w <= buf_w;
    end else begin
      sub <= sub + 1'b1;
    end
    pwm <= (step < act_w);
  end
endmodule`,
  },
  {
    id: 'jedi_servo_pwm_8bits',
    name: 'jedi_servo_pwm_8bits',
    title: 'ServoPWM-8bits',
    subtitle: 'Collection-Jedi · 8-Bit RC Servo Driver',
    category: 'display-io',
    collection: 'Collection-Jedi',
    colorTheme: 'teal',
    symbolKey: 'pwm_waves',
    description: 'RC Servo PWM generator producing 10 us-stepped pulses (pos*10 us) every MS milliseconds.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'pos', name: 'pos[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'write', name: 'write', direction: 'input', width: 1, type: 'bit' },
      { id: 'ena', name: 'ena', direction: 'input', width: 1, type: 'bit' },
      { id: 'pwm', name: 'pwm', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [
      {
        name: 'CLK_HZ',
        type: 'number',
        defaultValue: 25000000,
        description: 'System clock frequency (Hz)',
        options: ['12000000', '25000000', '50000000', '100000000'],
        optionLabels: {
          '12000000': '12 MHz',
          '25000000': '25 MHz (Colorlight Y1 · Default)',
          '50000000': '50 MHz',
          '100000000': '100 MHz',
        },
      },
      {
        name: 'MS',
        type: 'number',
        defaultValue: 20,
        description: 'Servo refresh period (ms)',
        options: ['10', '15', '20', '25', '50'],
        optionLabels: {
          '10': '10 ms (100 Hz)',
          '20': '20 ms (50 Hz RC Servo · Default)',
          '50': '50 ms (20 Hz)',
        },
      },
    ],
    resources: { luts: 48, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_servo_pwm_8bits #(
  parameter integer CLK_HZ = 25000000,
  parameter integer MS = 20
) (
  input  wire       clk,
  input  wire [7:0] pos,
  input  wire       write,
  input  wire       ena,
  output reg        pwm = 1'b0
);
  localparam integer US10_TICKS = (CLK_HZ / 100000);
  localparam integer PERIOD_10US = (MS * 100);
  reg [15:0] div10 = 16'd0;
  reg [11:0] frame = 12'd0;
  reg [7:0]  pos_r = 8'd140;
  reg [7:0]  pos_act = 8'd140;

  always @(posedge clk) begin
    if (write) pos_r <= pos;
    if (!ena) begin
      div10 <= 16'd0;
      frame <= 12'd0;
      pwm <= 1'b0;
    end else if (div10 >= US10_TICKS - 1) begin
      div10 <= 16'd0;
      if (frame >= PERIOD_10US - 1) begin
        frame <= 12'd0;
        pos_act <= pos_r;
      end else begin
        frame <= frame + 1'b1;
      end
      pwm <= (frame < {4'd0, pos_act});
    end else begin
      div10 <= div10 + 1'b1;
    end
  end
endmodule`,
  },
  {
    id: 'jedi_servo_time_20ms',
    name: 'jedi_servo_time_20ms',
    title: 'ServoTime-20ms',
    subtitle: 'Collection-Jedi · 20ms Periodic RC Servo PWM',
    category: 'display-io',
    collection: 'Collection-Jedi',
    colorTheme: 'teal',
    symbolKey: 'pwm_waves',
    description: 'Continuous 20 ms frame RC servo pulse generator (10 us resolution) from Collection-Jedi.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'pos', name: 'pos[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'o', name: 'o', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [
      {
        name: 'CLK_HZ',
        type: 'number',
        defaultValue: 25000000,
        description: 'System clock frequency (Hz)',
        options: ['12000000', '25000000', '50000000', '100000000'],
        optionLabels: {
          '12000000': '12 MHz',
          '25000000': '25 MHz (Colorlight Y1 · Default)',
          '50000000': '50 MHz',
          '100000000': '100 MHz',
        },
      },
    ],
    resources: { luts: 38, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module jedi_servo_time_20ms #(
  parameter integer CLK_HZ = 25000000
) (
  input  wire       clk,
  input  wire [7:0] pos,
  output reg        o = 1'b0
);
  localparam integer US10_TICKS = (CLK_HZ / 100000);
  localparam integer T_FRAME = 2000;
  reg [15:0] div10 = 16'd0;
  reg [10:0] cont_tics = 11'd0;
  reg [7:0]  pos_r = 8'd150;

  always @(posedge clk) begin
    if (div10 >= US10_TICKS - 1) begin
      div10 <= 16'd0;
      if (cont_tics == T_FRAME - 1) begin
        cont_tics <= 11'd0;
        pos_r <= pos;
      end else begin
        cont_tics <= cont_tics + 1'b1;
      end
      o <= (cont_tics <= {3'd0, pos_r});
    end else begin
      div10 <= div10 + 1'b1;
    end
  end
endmodule`,
  },
];
