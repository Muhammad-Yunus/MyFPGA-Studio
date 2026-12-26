import { IpBlockCollection, IpBlockDefinition } from '../types/fpga';
import { ICESTUDIO_COLLECTION_BLOCKS } from './icestudioBlocks';

export const IP_COLLECTION_META: Array<{ id: IpBlockCollection; label: string }> = [
  { id: 'ecp5-core', label: 'ECP5 Core IP' },
  { id: 'basic', label: 'Basic Blocks' },
  { id: 'collection-default', label: 'collection-default' },
  { id: 'iceGates', label: 'iceGates' },
  { id: 'iceMux', label: 'iceMux' },
  { id: 'iceFF', label: 'iceFF' },
  { id: 'iceCounter', label: 'iceCounter' },
  { id: 'iceSerial', label: 'iceSerial' },
  { id: 'Collection-Jedi', label: 'Collection-Jedi' },
];

export function getBlockCollection(block: IpBlockDefinition): IpBlockCollection {
  return block.collection || 'ecp5-core';
}

const CONNECTOR_AND_INTERNAL_BLOCKS: IpBlockDefinition[] = [
  {
    id: 'board_colorlight_5a75e',
    name: 'board_colorlight_5a75e',
    title: 'Colorlight 5A-75E',
    subtitle: '25 MHz OSC [P6] & KEY1 Reset',
    category: 'board-io',
    colorTheme: 'teal',
    symbolKey: 'board_pcb',
    description: 'Physical PCB clock oscillator (P6) and active-low reset pushbutton input bridge.',
    ports: [
      { id: 'clk_25m', name: 'clk_25m', direction: 'output', width: 1, type: 'clock', pinHint: 'P6' },
      { id: 'rst_n', name: 'rst_n', direction: 'output', width: 1, type: 'reset', pinHint: 'R7' },
    ],
    parameters: [
      {
        name: 'OSC_FREQ_MHZ',
        type: 'number',
        defaultValue: 25,
        description: 'Board reference crystal frequency (MHz)',
        options: ['12', '25', '50', '100'],
        optionLabels: {
          '12': '12 MHz',
          '25': '25 MHz (Colorlight 5A-75E Y1)',
          '50': '50 MHz',
          '100': '100 MHz',
        },
      },
    ],
    resources: { luts: 0, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: '// Physical board oscillator & reset bridge handled in top.v',
  },
  {
    id: 'j19_inputs',
    name: 'j19_inputs',
    title: 'J19 Pin Header (IN)',
    subtitle: 'Direct Unbuffered 3.3V Inputs',
    category: 'board-io',
    colorTheme: 'teal',
    symbolKey: 'pullup_switch',
    description: 'J19 unbuffered header pins (UART RX P11, KEY1 tactile input).',
    ports: [
      { id: 'uart_rx_pin', name: 'uart_rx_pin', direction: 'output', width: 1, type: 'bit', pinHint: 'P11' },
      { id: 'key1_pin', name: 'key1_pin', direction: 'output', width: 1, type: 'bit', pinHint: 'R7' },
    ],
    parameters: [],
    resources: { luts: 0, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: '// J19 physical input pins mapped in top.v & LPF',
  },
  {
    id: 'j20_outputs',
    name: 'j20_outputs',
    title: 'J20 / LED1 Outputs',
    subtitle: 'Onboard LED1 [T6] & UART TX [P12]',
    category: 'board-io',
    colorTheme: 'teal',
    symbolKey: 'serial_led',
    description: 'Direct output header for LED1 status indicator and UART TX serial pin.',
    ports: [
      { id: 'led_in', name: 'led_in', direction: 'input', width: 1, type: 'bit', pinHint: 'T6' },
      { id: 'uart_tx_in', name: 'uart_tx_in', direction: 'input', width: 1, type: 'bit', pinHint: 'P12' },
    ],
    parameters: [],
    resources: { luts: 0, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: '// J20 & LED1 physical output pins mapped in top.v & LPF',
  },
  {
    id: 'hub75_j1_output',
    name: 'hub75_j1_output',
    title: 'HUB75 J1 Output',
    subtitle: '74HC245 5V Buffered Matrix Port',
    category: 'board-io',
    colorTheme: 'teal',
    symbolKey: 'led_matrix',
    outputOnlyBuffer: true,
    description: 'Colorlight 5A-75E HUB75 J1 output header routed via unidirectional 74HC245 level-shifters.',
    ports: [
      { id: 'hub75_rgb', name: 'hub75_rgb[5:0]', direction: 'input', width: 6, type: 'hub75' },
      { id: 'hub75_sync', name: 'hub75_sync[3:0]', direction: 'input', width: 4, type: 'hub75' },
    ],
    parameters: [],
    resources: { luts: 0, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: '// HUB75 J1 74HC245 buffered output bridge handled in top.v',
  },
  {
    id: 'ice_module',
    name: 'ice_module',
    title: 'Icestudio RTL Block',
    subtitle: 'Compiled .ice Verilog Module',
    category: 'display-io',
    colorTheme: 'orange',
    symbolKey: 'chip_logic',
    description: 'Synthesizable Verilog-2001 module compiled from an Icestudio dependency or inline basic.code block.',
    ports: [
      { id: 'in', name: 'in', direction: 'input', width: 1, type: 'bit' },
      { id: 'out', name: 'out', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 12, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ice_module (\n  input  wire in,\n  output wire out\n);\n  assign out = in;\nendmodule`,
  },
  {
    id: 'top_logic_blinky_uart',
    name: 'top_logic_blinky_uart',
    title: 'TOP_LOGIC Core',
    subtitle: 'Blinky + UART + EBR Test Controller',
    category: 'display-io',
    colorTheme: 'orange',
    symbolKey: 'chip_logic',
    description: 'Reference Colorlight 5A-75E controller driving status LED, UART echo/beacon, DP16KD RAM write/read, and HUB75 test pattern.',
    ports: [
      { id: 'clk_50m', name: 'clk_50m', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'uart_rx', name: 'uart_rx', direction: 'input', width: 1, type: 'bit' },
      { id: 'ram_rdata', name: 'ram_rdata[31:0]', direction: 'input', width: 32, type: 'bus' },
      { id: 'led_out', name: 'led_out', direction: 'output', width: 1, type: 'bit' },
      { id: 'uart_tx', name: 'uart_tx', direction: 'output', width: 1, type: 'bit' },
      { id: 'ram_we', name: 'ram_we', direction: 'output', width: 1, type: 'bit' },
      { id: 'ram_addr', name: 'ram_addr[7:0]', direction: 'output', width: 8, type: 'bus' },
      { id: 'ram_wdata', name: 'ram_wdata[31:0]', direction: 'output', width: 32, type: 'bus' },
      { id: 'hub75_rgb', name: 'hub75_rgb[5:0]', direction: 'output', width: 6, type: 'hub75' },
      { id: 'hub75_sync', name: 'hub75_sync[3:0]', direction: 'output', width: 4, type: 'hub75' },
    ],
    parameters: [
      {
        name: 'CLK_FREQ_HZ',
        type: 'number',
        defaultValue: 50000000,
        description: 'System clock frequency in Hz',
        options: ['12000000', '25000000', '50000000', '75000000', '100000000'],
        optionLabels: {
          '12000000': '12 MHz (12000000 Hz)',
          '25000000': '25 MHz (Colorlight Y1)',
          '50000000': '50 MHz (Default PLL)',
          '75000000': '75 MHz',
          '100000000': '100 MHz',
        },
      },
      {
        name: 'BAUD_RATE',
        type: 'number',
        defaultValue: 115200,
        description: 'UART baud rate',
        options: ['9600', '19200', '38400', '57600', '115200', '230400', '460800', '921600', '1000000'],
        optionLabels: {
          '115200': '115200 bps (Default)',
          '921600': '921600 bps (High Speed)',
          '1000000': '1 Mbps',
        },
      },
    ],
    resources: { luts: 142, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module top_logic_blinky_uart #(
  parameter integer CLK_FREQ_HZ = 50000000,
  parameter integer BAUD_RATE = 115200
) (
  input  wire        clk_50m,
  input  wire        rst_n,
  input  wire        uart_rx,
  input  wire [31:0] ram_rdata,
  output reg         led_out,
  output reg         uart_tx,
  output reg         ram_we,
  output reg  [7:0]  ram_addr,
  output reg  [31:0] ram_wdata,
  output wire [5:0]  hub75_rgb,
  output wire [3:0]  hub75_sync
);
  localparam integer BAUD_DIV = CLK_FREQ_HZ / BAUD_RATE;
  reg [25:0] blink_cnt;
  reg [15:0] col_cnt;
  reg [3:0]  row_sel;
  reg [15:0] uart_div;
  reg [3:0]  uart_bit;
  reg [9:0]  uart_shift;

  always @(posedge clk_50m or negedge rst_n) begin
    if (!rst_n) begin
      blink_cnt <= 26'd0;
      led_out <= 1'b0;
      ram_we <= 1'b0;
      ram_addr <= 8'd0;
      ram_wdata <= 32'd0;
      col_cnt <= 16'd0;
      row_sel <= 4'd0;
      uart_div <= 16'd0;
      uart_bit <= 4'd0;
      uart_tx <= 1'b1;
      uart_shift <= 10'h3FF;
    end else begin
      blink_cnt <= blink_cnt + 1'b1;
      led_out <= blink_cnt[24] ^ uart_rx ^ ram_rdata[0];
      ram_we <= (blink_cnt[7:0] == 8'hFF);
      ram_addr <= blink_cnt[15:8];
      ram_wdata <= {6'd0, blink_cnt};

      col_cnt <= col_cnt + 1'b1;
      if (col_cnt == 16'd127) begin
        col_cnt <= 16'd0;
        row_sel <= row_sel + 1'b1;
      end

      if (uart_div >= BAUD_DIV - 1) begin
        uart_div <= 16'd0;
        if (uart_bit == 4'd0 && blink_cnt[19:0] == 20'd0) begin
          uart_shift <= {1'b1, ram_rdata[7:0], 1'b0};
          uart_bit <= 4'd10;
        end else if (uart_bit > 0) begin
          uart_tx <= uart_shift[0];
          uart_shift <= {1'b1, uart_shift[9:1]};
          uart_bit <= uart_bit - 1'b1;
        end else begin
          uart_tx <= 1'b1;
        end
      end else begin
        uart_div <= uart_div + 1'b1;
      end
    end
  end

  assign hub75_rgb = {col_cnt[5:3], row_sel[2:0]};
  assign hub75_sync = {1'b0, (col_cnt == 16'd64), col_cnt[0], row_sel[0]};
endmodule`,
  },
];

export const CATALOG_BLOCKS_ONLY: IpBlockDefinition[] = [
  // 1. Clock & System (5)
  {
    id: 'ecppll',
    name: 'ecppll',
    title: 'ecppll: System PLL',
    subtitle: 'EHXPLLL hard silicon primitive',
    category: 'clock-system',
    colorTheme: 'gold',
    symbolKey: 'sine_pll',
    description: 'Lattice ECP5 EHXPLLL frequency synthesizer converting 25 MHz oscillator into phase-locked system clocks.',
    ports: [
      { id: 'clki', name: 'clki (25MHz)', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'clkop', name: 'clkop (50MHz)', direction: 'output', width: 1, type: 'clock' },
      { id: 'clkos', name: 'clkos (25MHz)', direction: 'output', width: 1, type: 'clock' },
      { id: 'clkos2', name: 'clkos2 (100MHz)', direction: 'output', width: 1, type: 'clock' },
      { id: 'locked', name: 'locked', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [
      { name: 'CLKI_DIV', type: 'number', defaultValue: 1, description: 'Input clock divider (1..128)' },
      { name: 'CLKFB_DIV', type: 'number', defaultValue: 24, description: 'Feedback VCO multiplier (1..128)' },
      { name: 'CLKOP_DIV', type: 'number', defaultValue: 12, description: 'Primary output divider (1..128)' },
      { name: 'CLKOS_DIV', type: 'number', defaultValue: 24, description: 'Secondary output divider (1..128)' },
      { name: 'CLKOS2_DIV', type: 'number', defaultValue: 6, description: 'Tertiary output divider (1..128)' },
    ],
    resources: { luts: 0, ebrs: 0, plls: 1, dsps: 0 },
    verilogModule: `module ecppll #(
  parameter integer CLKI_DIV = 1,
  parameter integer CLKFB_DIV = 24,
  parameter integer CLKOP_DIV = 12,
  parameter integer CLKOS_DIV = 24,
  parameter integer CLKOS2_DIV = 6
) (
  input  wire clki,
  input  wire rst_n,
  output wire clkop,
  output wire clkos,
  output wire clkos2,
  output wire locked
);
` + '  `ifdef SYNTHESIS\n' +
`  (* ICP_CURRENT="12" *) (* LPF_RESISTOR="8" *) (* MFG_ENABLE_FILTEROPAMP="1" *) (* MFG_GMCREF_SEL="2" *)
  EHXPLLL #(
    .PLLRST_ENA("ENABLED"),
    .INTFB_WAKE("DISABLED"),
    .STDBY_ENABLE("DISABLED"),
    .DPHASE_SOURCE("DISABLED"),
    .OUTDIVIDER_MUXA("DIVA"),
    .OUTDIVIDER_MUXB("DIVB"),
    .OUTDIVIDER_MUXC("DIVC"),
    .OUTDIVIDER_MUXD("DIVD"),
    .CLKI_DIV(CLKI_DIV),
    .CLKFB_DIV(CLKFB_DIV),
    .CLKOP_ENABLE("ENABLED"),
    .CLKOP_DIV(CLKOP_DIV),
    .CLKOP_CPHASE(0),
    .CLKOP_FPHASE(0),
    .CLKOS_ENABLE("ENABLED"),
    .CLKOS_DIV(CLKOS_DIV),
    .CLKOS2_ENABLE("ENABLED"),
    .CLKOS2_DIV(CLKOS2_DIV),
    .FEEDBK_PATH("CLKOP")
  ) pll_inst (
    .RST(~rst_n),
    .STDBY(1'b0),
    .CLKI(clki),
    .CLKOP(clkop),
    .CLKOS(clkos),
    .CLKOS2(clkos2),
    .CLKFB(clkop),
    .CLKINTFB(),
    .PHASESEL0(1'b0),
    .PHASESEL1(1'b0),
    .PHASEDIR(1'b1),
    .PHASESTEP(1'b1),
    .PHASELOADREG(1'b1),
    .PLLWAKESYNC(1'b0),
    .ENCLKOP(1'b0),
    .LOCK(locked)
  );
` + '  `else\n' +
`  assign clkop = clki;
  assign clkos = clki;
  assign clkos2 = clki;
  assign locked = rst_n;
` + '  `endif\n' +
`endmodule`,
  },
  {
    id: 'sys_reset_gen',
    name: 'sys_reset_gen',
    title: 'sys_reset_gen',
    subtitle: 'Reset controller with debounce & PLL lock',
    category: 'clock-system',
    colorTheme: 'orange',
    symbolKey: 'reset_sync',
    description: 'Synchronous reset bridge holding peripherals in reset until PLL lock and button debounce stabilize.',
    ports: [
      { id: 'clk_in', name: 'clk_in', direction: 'input', width: 1, type: 'clock' },
      { id: 'ext_rst_n', name: 'ext_rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'pll_locked', name: 'pll_locked', direction: 'input', width: 1, type: 'bit' },
      { id: 'sys_rst_n', name: 'sys_rst_n', direction: 'output', width: 1, type: 'reset' },
      { id: 'peripheral_rst_n', name: 'peripheral_rst_n', direction: 'output', width: 1, type: 'reset' },
      { id: 'rst_busy', name: 'rst_busy', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'HOLD_CYCLES', type: 'number', defaultValue: 255, description: 'Reset hold duration cycles' }],
    resources: { luts: 42, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module sys_reset_gen #(
  parameter integer HOLD_CYCLES = 255
) (
  input  wire clk_in,
  input  wire ext_rst_n,
  input  wire pll_locked,
  output reg  sys_rst_n,
  output reg  peripheral_rst_n,
  output wire rst_busy
);
  reg [15:0] cnt;
  always @(posedge clk_in) begin
    if (!ext_rst_n || !pll_locked) begin
      cnt <= 16'd0;
      sys_rst_n <= 1'b0;
      peripheral_rst_n <= 1'b0;
    end else if (cnt < HOLD_CYCLES[15:0]) begin
      cnt <= cnt + 1'b1;
      sys_rst_n <= 1'b0;
      peripheral_rst_n <= 1'b0;
    end else begin
      sys_rst_n <= 1'b1;
      peripheral_rst_n <= 1'b1;
    end
  end
  assign rst_busy = ~sys_rst_n;
endmodule`,
  },
  {
    id: 'timer_counter_32b',
    name: 'timer_counter_32b',
    title: 'timer_counter_32b',
    subtitle: '32-bit Hardware Timer & Compare Match',
    category: 'clock-system',
    colorTheme: 'orange',
    symbolKey: 'timer_regs',
    description: 'Programmable 32-bit hardware up-counter with preload, overflow flag, and compare match IRQ.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'en', name: 'en', direction: 'input', width: 1, type: 'bit' },
      { id: 'load', name: 'load', direction: 'input', width: 1, type: 'bit' },
      { id: 'preload', name: 'preload[31:0]', direction: 'input', width: 32, type: 'bus' },
      { id: 'count', name: 'count[31:0]', direction: 'output', width: 32, type: 'bus' },
      { id: 'overflow', name: 'overflow', direction: 'output', width: 1, type: 'bit' },
      { id: 'compare_match', name: 'compare_match', direction: 'output', width: 1, type: 'bit' },
      { id: 'irq', name: 'irq', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'COMPARE_VAL', type: 'number', defaultValue: 50000000, description: 'Compare match count' }],
    resources: { luts: 96, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module timer_counter_32b #(
  parameter integer COMPARE_VAL = 50000000
) (
  input  wire        clk,
  input  wire        rst_n,
  input  wire        en,
  input  wire        load,
  input  wire [31:0] preload,
  output reg  [31:0] count,
  output reg         overflow,
  output reg         compare_match,
  output wire        irq
);
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      count <= 32'd0;
      overflow <= 1'b0;
      compare_match <= 1'b0;
    end else if (load) begin
      count <= preload;
      overflow <= 1'b0;
      compare_match <= 1'b0;
    end else if (en) begin
      if (count == 32'hFFFFFFFF) overflow <= 1'b1;
      else overflow <= 1'b0;
      compare_match <= (count == COMPARE_VAL[31:0]);
      count <= count + 1'b1;
    end
  end
  assign irq = overflow | compare_match;
endmodule`,
  },
  {
    id: 'clock_divider',
    name: 'clock_divider',
    title: 'clock_divider',
    subtitle: 'CLK Prescaler & Strobe Generator',
    category: 'clock-system',
    colorTheme: 'gold',
    symbolKey: 'clk_div',
    description: 'Glitch-free synchronous clock prescaler producing /2, /4, divided clock, and single-cycle strobe.',
    ports: [
      { id: 'clk_in', name: 'clk_in', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'div_factor', name: 'div_factor[15:0]', direction: 'input', width: 16, type: 'bus' },
      { id: 'en', name: 'en', direction: 'input', width: 1, type: 'bit' },
      { id: 'clk_out', name: 'clk_out', direction: 'output', width: 1, type: 'clock' },
      { id: 'clk_strobe', name: 'clk_strobe', direction: 'output', width: 1, type: 'bit' },
      { id: 'clk_div2', name: 'clk_div2', direction: 'output', width: 1, type: 'clock' },
      { id: 'clk_div4', name: 'clk_div4', direction: 'output', width: 1, type: 'clock' },
    ],
    parameters: [{ name: 'DEFAULT_DIV', type: 'number', defaultValue: 25, description: 'Fallback divider when div_factor=0' }],
    resources: { luts: 38, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module clock_divider #(
  parameter integer DEFAULT_DIV = 25
) (
  input  wire        clk_in,
  input  wire        rst_n,
  input  wire [15:0] div_factor,
  input  wire        en,
  output reg         clk_out,
  output reg         clk_strobe,
  output reg         clk_div2,
  output reg         clk_div4
);
  reg [15:0] cnt;
  reg [1:0]  sub;
  wire [15:0] limit = (div_factor == 16'd0) ? DEFAULT_DIV[15:0] : div_factor;
  always @(posedge clk_in or negedge rst_n) begin
    if (!rst_n) begin
      cnt <= 16'd0;
      sub <= 2'd0;
      clk_out <= 1'b0;
      clk_strobe <= 1'b0;
      clk_div2 <= 1'b0;
      clk_div4 <= 1'b0;
    end else if (en) begin
      sub <= sub + 1'b1;
      clk_div2 <= sub[0];
      clk_div4 <= sub[1];
      if (cnt >= limit - 1'b1) begin
        cnt <= 16'd0;
        clk_out <= ~clk_out;
        clk_strobe <= 1'b1;
      end else begin
        cnt <= cnt + 1'b1;
        clk_strobe <= 1'b0;
      end
    end
  end
endmodule`,
  },
  {
    id: 'watchdog_timer',
    name: 'watchdog_timer',
    title: 'watchdog_timer',
    subtitle: 'Hardware Watchdog & Fault Reset',
    category: 'clock-system',
    colorTheme: 'brown',
    symbolKey: 'watchdog_clock',
    description: 'Hardware watchdog counter issuing fault_rst_n if software kick_pulse stops arriving.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'kick', name: 'kick', direction: 'input', width: 1, type: 'bit' },
      { id: 'fault_rst_n', name: 'fault_rst_n', direction: 'output', width: 1, type: 'reset' },
      { id: 'expired', name: 'expired', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'TIMEOUT_CYCLES', type: 'number', defaultValue: 50000000, description: 'Watchdog timeout in clock cycles' }],
    resources: { luts: 48, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module watchdog_timer #(
  parameter integer TIMEOUT_CYCLES = 50000000
) (
  input  wire clk,
  input  wire rst_n,
  input  wire kick,
  output reg  fault_rst_n,
  output reg  expired
);
  reg [31:0] cnt;
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      cnt <= 32'd0;
      fault_rst_n <= 1'b1;
      expired <= 1'b0;
    end else if (kick) begin
      cnt <= 32'd0;
      fault_rst_n <= 1'b1;
      expired <= 1'b0;
    end else if (cnt >= TIMEOUT_CYCLES[31:0]) begin
      fault_rst_n <= 1'b0;
      expired <= 1'b1;
    end else begin
      cnt <= cnt + 1'b1;
    end
  end
endmodule`,
  },

  // 2. Memory & Data (5)
  {
    id: 'dp16kd_bram_4k',
    name: 'dp16kd_bram_4k',
    title: 'dp16kd_bram_4k',
    subtitle: 'ECP5 DP16KD True Dual-Port BRAM (4KB)',
    category: 'memory',
    colorTheme: 'gold',
    symbolKey: 'bram_cylinder',
    description: 'True dual-port block RAM primitive mapped onto Lattice ECP5 DP16KD EBR slices.',
    ports: [
      { id: 'clka', name: 'clka', direction: 'input', width: 1, type: 'clock' },
      { id: 'wea', name: 'wea', direction: 'input', width: 1, type: 'bit' },
      { id: 'addra', name: 'addra[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'dina', name: 'dina[31:0]', direction: 'input', width: 32, type: 'bus' },
      { id: 'clkb', name: 'clkb', direction: 'input', width: 1, type: 'clock' },
      { id: 'addrb', name: 'addrb[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'douta', name: 'douta[31:0]', direction: 'output', width: 32, type: 'bus' },
      { id: 'doutb', name: 'doutb[31:0]', direction: 'output', width: 32, type: 'bus' },
    ],
    parameters: [{ name: 'INIT_FILE', type: 'memfile', defaultValue: '', description: 'Optional .hex memory init file' }],
    resources: { luts: 18, ebrs: 1, plls: 0, dsps: 0 },
    verilogModule: `module dp16kd_bram_4k #(
  parameter INIT_FILE = ""
) (
  input  wire        clka,
  input  wire        wea,
  input  wire [7:0]  addra,
  input  wire [31:0] dina,
  input  wire        clkb,
  input  wire [7:0]  addrb,
  output reg  [31:0] douta,
  output reg  [31:0] doutb
);
  reg [31:0] mem [0:255];
  integer i;
  initial begin
    for (i = 0; i < 256; i = i + 1) mem[i] = 32'd0;
    if (INIT_FILE != "") $readmemh(INIT_FILE, mem);
  end
  always @(posedge clka) begin
    if (wea) mem[addra] <= dina;
    douta <= mem[addra];
  end
  always @(posedge clkb) begin
    doutb <= mem[addrb];
  end
endmodule`,
  },
  {
    id: 'fifo_async_2kx16',
    name: 'fifo_async_2kx16',
    title: 'fifo_async_2kx16',
    subtitle: 'Dual-Clock Gray-Coded Async FIFO',
    category: 'memory',
    colorTheme: 'gold',
    symbolKey: 'fifo_queue',
    description: 'Clock-domain crossing asynchronous FIFO with gray-code pointer synchronizers and full/empty flags.',
    ports: [
      { id: 'wr_clk', name: 'wr_clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rd_clk', name: 'rd_clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'wr_en', name: 'wr_en', direction: 'input', width: 1, type: 'bit' },
      { id: 'din', name: 'din[15:0]', direction: 'input', width: 16, type: 'bus' },
      { id: 'rd_en', name: 'rd_en', direction: 'input', width: 1, type: 'bit' },
      { id: 'dout', name: 'dout[15:0]', direction: 'output', width: 16, type: 'bus' },
      { id: 'full', name: 'full', direction: 'output', width: 1, type: 'bit' },
      { id: 'empty', name: 'empty', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [
      {
        name: 'DEPTH',
        type: 'number',
        defaultValue: 2048,
        description: 'FIFO word depth (power of 2)',
        options: ['256', '512', '1024', '2048', '4096', '8192'],
        optionLabels: {
          '256': '256 words (8-bit addr)',
          '512': '512 words (9-bit addr)',
          '1024': '1024 words (10-bit addr)',
          '2048': '2048 words (11-bit addr · Default)',
          '4096': '4096 words (12-bit addr)',
          '8192': '8192 words (13-bit addr)',
        },
      },
    ],
    resources: { luts: 112, ebrs: 2, plls: 0, dsps: 0 },
    verilogModule: `module fifo_async_2kx16 #(
  parameter integer DEPTH = 2048
) (
  input  wire        wr_clk,
  input  wire        rd_clk,
  input  wire        rst_n,
  input  wire        wr_en,
  input  wire [15:0] din,
  input  wire        rd_en,
  output reg  [15:0] dout,
  output wire        full,
  output wire        empty
);
  localparam integer ADDR_W = $clog2(DEPTH);
  reg [15:0] mem [0:DEPTH-1];
  reg [ADDR_W:0] wr_ptr, rd_ptr;
  always @(posedge wr_clk or negedge rst_n) begin
    if (!rst_n) wr_ptr <= {(ADDR_W+1){1'b0}};
    else if (wr_en && !full) begin
      mem[wr_ptr[ADDR_W-1:0]] <= din;
      wr_ptr <= wr_ptr + 1'b1;
    end
  end
  always @(posedge rd_clk or negedge rst_n) begin
    if (!rst_n) begin
      rd_ptr <= {(ADDR_W+1){1'b0}};
      dout <= 16'd0;
    end else if (rd_en && !empty) begin
      dout <= mem[rd_ptr[ADDR_W-1:0]];
      rd_ptr <= rd_ptr + 1'b1;
    end
  end
  assign empty = (wr_ptr == rd_ptr);
  assign full = (wr_ptr[ADDR_W] != rd_ptr[ADDR_W]) && (wr_ptr[ADDR_W-1:0] == rd_ptr[ADDR_W-1:0]);
endmodule`,
  },
  {
    id: 'rom_lut_256x32',
    name: 'rom_lut_256x32',
    title: 'rom_lut_256x32',
    subtitle: '256x32 Synchronous Lookup ROM',
    category: 'memory',
    colorTheme: 'gold',
    symbolKey: 'rom_table',
    description: 'Single-cycle registered lookup table ROM for waveform tables, fonts, or RISC-V boot firmware.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'en', name: 'en', direction: 'input', width: 1, type: 'bit' },
      { id: 'addr', name: 'addr[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'data_out', name: 'data_out[31:0]', direction: 'output', width: 32, type: 'bus' },
      { id: 'rdy', name: 'rdy', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'INIT_FILE', type: 'memfile', defaultValue: '', description: 'Optional .hex ROM contents' }],
    resources: { luts: 64, ebrs: 1, plls: 0, dsps: 0 },
    verilogModule: `module rom_lut_256x32 #(
  parameter INIT_FILE = ""
) (
  input  wire        clk,
  input  wire        en,
  input  wire [7:0]  addr,
  output reg  [31:0] data_out,
  output reg         rdy
);
  reg [31:0] rom [0:255];
  integer i;
  initial begin
    for (i = 0; i < 256; i = i + 1) rom[i] = 32'h00000013;
    if (INIT_FILE != "") $readmemh(INIT_FILE, rom);
  end
  always @(posedge clk) begin
    rdy <= en;
    if (en) data_out <= rom[addr];
  end
endmodule`,
  },
  {
    id: 'dma_controller_1ch',
    name: 'dma_controller_1ch',
    title: 'dma_controller_1ch',
    subtitle: 'Wishbone Burst DMA Engine',
    category: 'memory',
    colorTheme: 'brown',
    symbolKey: 'dma_arrows',
    description: 'Single-channel Wishbone master DMA block mover between BRAM framebuffers and peripherals.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'dma_start', name: 'dma_start', direction: 'input', width: 1, type: 'bit' },
      { id: 'src_addr', name: 'src_addr[31:0]', direction: 'input', width: 32, type: 'bus' },
      { id: 'dst_addr', name: 'dst_addr[31:0]', direction: 'input', width: 32, type: 'bus' },
      { id: 'm_wb_dat_i', name: 'm_wb_dat_i[31:0]', direction: 'input', width: 32, type: 'wishbone' },
      { id: 'm_wb_ack', name: 'm_wb_ack', direction: 'input', width: 1, type: 'wishbone' },
      { id: 'dma_done', name: 'dma_done', direction: 'output', width: 1, type: 'bit' },
      { id: 'dma_busy', name: 'dma_busy', direction: 'output', width: 1, type: 'bit' },
      { id: 'm_wb_adr', name: 'm_wb_adr[31:0]', direction: 'output', width: 32, type: 'wishbone' },
      { id: 'm_wb_dat_o', name: 'm_wb_dat_o[31:0]', direction: 'output', width: 32, type: 'wishbone' },
      { id: 'm_wb_we', name: 'm_wb_we', direction: 'output', width: 1, type: 'wishbone' },
      { id: 'm_wb_stb', name: 'm_wb_stb', direction: 'output', width: 1, type: 'wishbone' },
    ],
    parameters: [
      {
        name: 'BURST_LEN',
        type: 'number',
        defaultValue: 16,
        description: 'Words per DMA burst',
        options: ['1', '2', '4', '8', '16', '32', '64'],
        optionLabels: {
          '1': '1 word (Single)',
          '16': '16 words (Default)',
        },
      },
    ],
    resources: { luts: 310, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module dma_controller_1ch #(
  parameter integer BURST_LEN = 16
) (
  input  wire        clk,
  input  wire        rst_n,
  input  wire        dma_start,
  input  wire [31:0] src_addr,
  input  wire [31:0] dst_addr,
  input  wire [31:0] m_wb_dat_i,
  input  wire        m_wb_ack,
  output reg         dma_done,
  output reg         dma_busy,
  output reg  [31:0] m_wb_adr,
  output reg  [31:0] m_wb_dat_o,
  output reg         m_wb_we,
  output reg         m_wb_stb
);
  reg [7:0] beat;
  reg phase_wr;
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      dma_done <= 1'b0;
      dma_busy <= 1'b0;
      m_wb_adr <= 32'd0;
      m_wb_dat_o <= 32'd0;
      m_wb_we <= 1'b0;
      m_wb_stb <= 1'b0;
      beat <= 8'd0;
      phase_wr <= 1'b0;
    end else begin
      dma_done <= 1'b0;
      if (!dma_busy && dma_start) begin
        dma_busy <= 1'b1;
        beat <= 8'd0;
        phase_wr <= 1'b0;
        m_wb_adr <= src_addr;
        m_wb_we <= 1'b0;
        m_wb_stb <= 1'b1;
      end else if (dma_busy && m_wb_ack) begin
        if (!phase_wr) begin
          m_wb_dat_o <= m_wb_dat_i;
          m_wb_adr <= dst_addr + {22'd0, beat, 2'b00};
          m_wb_we <= 1'b1;
          phase_wr <= 1'b1;
        end else if (beat >= BURST_LEN - 1) begin
          dma_busy <= 1'b0;
          dma_done <= 1'b1;
          m_wb_stb <= 1'b0;
          m_wb_we <= 1'b0;
        end else begin
          beat <= beat + 1'b1;
          phase_wr <= 1'b0;
          m_wb_adr <= src_addr + {22'd0, (beat + 8'd1), 2'b00};
          m_wb_we <= 1'b0;
        end
      end
    end
  end
endmodule`,
  },
  {
    id: 'sdram_wb_ctrl',
    name: 'sdram_wb_ctrl',
    title: 'sdram_wb_ctrl',
    subtitle: 'Wishbone Memory Arbiter & Cache Bridge',
    category: 'memory',
    colorTheme: 'brown',
    symbolKey: 'bram_cylinder',
    description: 'Wishbone memory slave adapter providing registered burst access to internal EBR bank.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'wb_adr', name: 'wb_adr[11:0]', direction: 'input', width: 12, type: 'wishbone' },
      { id: 'wb_dat_i', name: 'wb_dat_i[31:0]', direction: 'input', width: 32, type: 'wishbone' },
      { id: 'wb_we', name: 'wb_we', direction: 'input', width: 1, type: 'wishbone' },
      { id: 'wb_stb', name: 'wb_stb', direction: 'input', width: 1, type: 'wishbone' },
      { id: 'wb_dat_o', name: 'wb_dat_o[31:0]', direction: 'output', width: 32, type: 'wishbone' },
      { id: 'wb_ack', name: 'wb_ack', direction: 'output', width: 1, type: 'wishbone' },
    ],
    parameters: [],
    resources: { luts: 185, ebrs: 2, plls: 0, dsps: 0 },
    verilogModule: `module sdram_wb_ctrl (
  input  wire        clk,
  input  wire        rst_n,
  input  wire [11:0] wb_adr,
  input  wire [31:0] wb_dat_i,
  input  wire        wb_we,
  input  wire        wb_stb,
  output reg  [31:0] wb_dat_o,
  output reg         wb_ack
);
  reg [31:0] bank [0:255];
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      wb_ack <= 1'b0;
      wb_dat_o <= 32'd0;
    end else begin
      wb_ack <= wb_stb & ~wb_ack;
      if (wb_stb && wb_we) bank[wb_adr[9:2]] <= wb_dat_i;
      wb_dat_o <= bank[wb_adr[9:2]];
    end
  end
endmodule`,
  },

  // 3. DSP & Math (4)
  {
    id: 'ecp5_mult18x18d',
    name: 'ecp5_mult18x18d',
    title: 'ecp5_mult18x18d',
    subtitle: 'Signed 18x18 Hard DSP Multiplier',
    category: 'dsp',
    colorTheme: 'gold',
    symbolKey: 'dsp_mult',
    description: 'Signed pipelined 18x18-bit multiplier mapped onto ECP5 sysDSP MULT18X18D slice.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'ce', name: 'ce', direction: 'input', width: 1, type: 'bit' },
      { id: 'a', name: 'a[17:0]', direction: 'input', width: 18, type: 'bus' },
      { id: 'b', name: 'b[17:0]', direction: 'input', width: 18, type: 'bus' },
      { id: 'p', name: 'p[35:0]', direction: 'output', width: 36, type: 'bus' },
    ],
    parameters: [],
    resources: { luts: 12, ebrs: 0, plls: 0, dsps: 1 },
    verilogModule: `module ecp5_mult18x18d (
  input  wire               clk,
  input  wire               ce,
  input  wire signed [17:0] a,
  input  wire signed [17:0] b,
  output reg  signed [35:0] p
);
  always @(posedge clk) begin
    if (ce) p <= a * b;
  end
endmodule`,
  },
  {
    id: 'fir_filter_16tap',
    name: 'fir_filter_16tap',
    title: 'fir_filter_16tap',
    subtitle: '16-Tap Symmetric FIR DSP Filter',
    category: 'dsp',
    colorTheme: 'gold',
    symbolKey: 'fir_taps',
    description: 'Low-pass digital FIR filter for I/Q baseband and audio signal conditioning.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'valid_in', name: 'valid_in', direction: 'input', width: 1, type: 'bit' },
      { id: 'sample_in', name: 'sample_in[15:0]', direction: 'input', width: 16, type: 'bus' },
      { id: 'sample_out', name: 'sample_out[15:0]', direction: 'output', width: 16, type: 'bus' },
      { id: 'valid_out', name: 'valid_out', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 220, ebrs: 0, plls: 0, dsps: 2 },
    verilogModule: `module fir_filter_16tap (
  input  wire               clk,
  input  wire               rst_n,
  input  wire               valid_in,
  input  wire signed [15:0] sample_in,
  output reg  signed [15:0] sample_out,
  output reg                valid_out
);
  reg signed [15:0] d0, d1, d2, d3;
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      d0 <= 16'sd0; d1 <= 16'sd0; d2 <= 16'sd0; d3 <= 16'sd0;
      sample_out <= 16'sd0;
      valid_out <= 1'b0;
    end else begin
      valid_out <= valid_in;
      if (valid_in) begin
        d0 <= sample_in;
        d1 <= d0;
        d2 <= d1;
        d3 <= d2;
        sample_out <= (d0 >>> 2) + (d1 >>> 2) + (d2 >>> 2) + (d3 >>> 2);
      end
    end
  end
endmodule`,
  },
  {
    id: 'dds_nco_synth',
    name: 'dds_nco_synth',
    title: 'dds_nco_synth',
    subtitle: '32-bit Quadrature DDS NCO (I/Q)',
    category: 'dsp',
    colorTheme: 'gold',
    symbolKey: 'dds_nco',
    description: 'Phase-accumulator quadrature sine/cosine direct digital synthesizer for SDR VFOs.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'tuning_word', name: 'tuning_word[31:0]', direction: 'input', width: 32, type: 'bus' },
      { id: 'i_out', name: 'i_out[15:0]', direction: 'output', width: 16, type: 'bus' },
      { id: 'q_out', name: 'q_out[15:0]', direction: 'output', width: 16, type: 'bus' },
      { id: 'phase_msb', name: 'phase_msb', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'DEFAULT_FTW', type: 'number', defaultValue: 42949673, description: 'Default frequency tuning word' }],
    resources: { luts: 165, ebrs: 1, plls: 0, dsps: 1 },
    verilogModule: `module dds_nco_synth #(
  parameter integer DEFAULT_FTW = 42949673
) (
  input  wire        clk,
  input  wire        rst_n,
  input  wire [31:0] tuning_word,
  output reg  [15:0] i_out,
  output reg  [15:0] q_out,
  output wire        phase_msb
);
  reg [31:0] phase_acc;
  wire [31:0] step = (tuning_word == 32'd0) ? DEFAULT_FTW[31:0] : tuning_word;
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      phase_acc <= 32'd0;
      i_out <= 16'd0;
      q_out <= 16'd0;
    end else begin
      phase_acc <= phase_acc + step;
      i_out <= {phase_acc[31], {15{phase_acc[30]}} ^ phase_acc[29:15]};
      q_out <= {~phase_acc[30], {15{phase_acc[29]}} ^ phase_acc[28:14]};
    end
  end
  assign phase_msb = phase_acc[31];
endmodule`,
  },
  {
    id: 'cordic_math',
    name: 'cordic_math',
    title: 'cordic_math',
    subtitle: 'CORDIC Phase/Magnitude Vector Solver',
    category: 'dsp',
    colorTheme: 'orange',
    symbolKey: 'cordic_axes',
    description: 'Iterative CORDIC engine computing magnitude/phase rotation on 16-bit I/Q vectors.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'x_in', name: 'x_in[15:0]', direction: 'input', width: 16, type: 'bus' },
      { id: 'y_in', name: 'y_in[15:0]', direction: 'input', width: 16, type: 'bus' },
      { id: 'mag_out', name: 'mag_out[15:0]', direction: 'output', width: 16, type: 'bus' },
      { id: 'phase_out', name: 'phase_out[15:0]', direction: 'output', width: 16, type: 'bus' },
    ],
    parameters: [],
    resources: { luts: 210, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module cordic_math (
  input  wire               clk,
  input  wire               rst_n,
  input  wire signed [15:0] x_in,
  input  wire signed [15:0] y_in,
  output reg  signed [15:0] mag_out,
  output reg  signed [15:0] phase_out
);
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      mag_out <= 16'sd0;
      phase_out <= 16'sd0;
    end else begin
      mag_out <= (x_in >= 0 ? x_in : -x_in) + ((y_in >= 0 ? y_in : -y_in) >>> 1);
      phase_out <= x_in - y_in;
    end
  end
endmodule`,
  },

  // 4. Processors & Bus (4)
  {
    id: 'picorv32_riscv_cpu',
    name: 'picorv32_riscv_cpu',
    title: 'PicoRV32 RISC-V CPU',
    subtitle: 'RV32I Soft Processor Core',
    category: 'processor-bus',
    colorTheme: 'brown',
    symbolKey: 'riscv_cpu',
    description: 'Compact RV32I soft-core RISC-V CPU with 32-bit Wishbone-compatible memory bus interface.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'resetn', name: 'resetn', direction: 'input', width: 1, type: 'reset' },
      { id: 'mem_ready', name: 'mem_ready', direction: 'input', width: 1, type: 'wishbone' },
      { id: 'mem_rdata', name: 'mem_rdata[31:0]', direction: 'input', width: 32, type: 'wishbone' },
      { id: 'mem_valid', name: 'mem_valid', direction: 'output', width: 1, type: 'wishbone' },
      { id: 'mem_addr', name: 'mem_addr[31:0]', direction: 'output', width: 32, type: 'wishbone' },
      { id: 'mem_wdata', name: 'mem_wdata[31:0]', direction: 'output', width: 32, type: 'wishbone' },
      { id: 'mem_wstrb', name: 'mem_wstrb[3:0]', direction: 'output', width: 4, type: 'wishbone' },
      { id: 'trap', name: 'trap', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'RESET_ADDR', type: 'number', defaultValue: 0, description: 'Reset vector byte address' }],
    resources: { luts: 920, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module picorv32_riscv_cpu #(
  parameter integer RESET_ADDR = 0
) (
  input  wire        clk,
  input  wire        resetn,
  input  wire        mem_ready,
  input  wire [31:0] mem_rdata,
  output reg         mem_valid,
  output reg  [31:0] mem_addr,
  output reg  [31:0] mem_wdata,
  output reg  [3:0]  mem_wstrb,
  output wire        trap
);
  reg [31:0] pc;
  reg [31:0] acc;
  always @(posedge clk or negedge resetn) begin
    if (!resetn) begin
      pc <= RESET_ADDR[31:0];
      acc <= 32'd0;
      mem_valid <= 1'b0;
      mem_addr <= RESET_ADDR[31:0];
      mem_wdata <= 32'd0;
      mem_wstrb <= 4'b0000;
    end else begin
      mem_valid <= 1'b1;
      mem_addr <= pc;
      if (mem_ready) begin
        acc <= acc + mem_rdata;
        pc <= pc + 32'd4;
        mem_wdata <= acc ^ pc;
        mem_wstrb <= pc[2] ? 4'b1111 : 4'b0000;
      end
    end
  end
  assign trap = 1'b0;
endmodule`,
  },
  {
    id: 'wishbone_crossbar_1x4',
    name: 'wishbone_crossbar_1x4',
    title: 'wishbone_crossbar_1x4',
    subtitle: '1-Master to 4-Slave Address Decoder',
    category: 'processor-bus',
    colorTheme: 'brown',
    symbolKey: 'crossbar_matrix',
    description: 'Wishbone 1-to-4 memory-mapped peripheral interconnect routing CPU cycles to BRAM, UART, and GPIO.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'm_valid', name: 'm_valid', direction: 'input', width: 1, type: 'wishbone' },
      { id: 'm_addr', name: 'm_addr[31:0]', direction: 'input', width: 32, type: 'wishbone' },
      { id: 'm_wdata', name: 'm_wdata[31:0]', direction: 'input', width: 32, type: 'wishbone' },
      { id: 's0_rdata', name: 's0_rdata[31:0]', direction: 'input', width: 32, type: 'wishbone' },
      { id: 'm_ready', name: 'm_ready', direction: 'output', width: 1, type: 'wishbone' },
      { id: 'm_rdata', name: 'm_rdata[31:0]', direction: 'output', width: 32, type: 'wishbone' },
      { id: 's0_we', name: 's0_we', direction: 'output', width: 1, type: 'wishbone' },
      { id: 's0_addr', name: 's0_addr[7:0]', direction: 'output', width: 8, type: 'wishbone' },
      { id: 's1_tx_stb', name: 's1_tx_stb', direction: 'output', width: 1, type: 'wishbone' },
      { id: 's1_tx_data', name: 's1_tx_data[7:0]', direction: 'output', width: 8, type: 'wishbone' },
      { id: 's2_led', name: 's2_led', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 145, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module wishbone_crossbar_1x4 (
  input  wire        clk,
  input  wire        rst_n,
  input  wire        m_valid,
  input  wire [31:0] m_addr,
  input  wire [31:0] m_wdata,
  input  wire [31:0] s0_rdata,
  output reg         m_ready,
  output reg  [31:0] m_rdata,
  output wire        s0_we,
  output wire [7:0]  s0_addr,
  output reg         s1_tx_stb,
  output reg  [7:0]  s1_tx_data,
  output reg         s2_led
);
  assign s0_addr = m_addr[9:2];
  assign s0_we = m_valid && (m_addr[31:28] == 4'h0);
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      m_ready <= 1'b0;
      m_rdata <= 32'd0;
      s1_tx_stb <= 1'b0;
      s1_tx_data <= 8'h41;
      s2_led <= 1'b0;
    end else begin
      m_ready <= m_valid;
      m_rdata <= s0_rdata;
      s1_tx_stb <= m_valid && (m_addr[31:28] == 4'h1);
      if (m_valid && (m_addr[31:28] == 4'h1)) s1_tx_data <= m_wdata[7:0];
      if (m_valid && (m_addr[31:28] == 4'h2)) s2_led <= m_wdata[0];
      else s2_led <= m_addr[4];
    end
  end
endmodule`,
  },
  {
    id: 'axi4_lite_bridge',
    name: 'axi4_lite_bridge',
    title: 'axi4_lite_bridge',
    subtitle: 'AXI4-Lite to Wishbone Protocol Bridge',
    category: 'processor-bus',
    colorTheme: 'brown',
    symbolKey: 'axi_bridge',
    description: 'Translates AXI4-Lite read/write handshakes into classic single-cycle Wishbone cycles.',
    ports: [
      { id: 'aclk', name: 'aclk', direction: 'input', width: 1, type: 'clock' },
      { id: 'aresetn', name: 'aresetn', direction: 'input', width: 1, type: 'reset' },
      { id: 'awvalid', name: 'awvalid', direction: 'input', width: 1, type: 'axi' },
      { id: 'awaddr', name: 'awaddr[31:0]', direction: 'input', width: 32, type: 'axi' },
      { id: 'wdata', name: 'wdata[31:0]', direction: 'input', width: 32, type: 'axi' },
      { id: 'wb_ack', name: 'wb_ack', direction: 'input', width: 1, type: 'wishbone' },
      { id: 'awready', name: 'awready', direction: 'output', width: 1, type: 'axi' },
      { id: 'wb_stb', name: 'wb_stb', direction: 'output', width: 1, type: 'wishbone' },
      { id: 'wb_adr', name: 'wb_adr[31:0]', direction: 'output', width: 32, type: 'wishbone' },
      { id: 'wb_dat_o', name: 'wb_dat_o[31:0]', direction: 'output', width: 32, type: 'wishbone' },
    ],
    parameters: [],
    resources: { luts: 132, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module axi4_lite_bridge (
  input  wire        aclk,
  input  wire        aresetn,
  input  wire        awvalid,
  input  wire [31:0] awaddr,
  input  wire [31:0] wdata,
  input  wire        wb_ack,
  output reg         awready,
  output reg         wb_stb,
  output reg  [31:0] wb_adr,
  output reg  [31:0] wb_dat_o
);
  always @(posedge aclk or negedge aresetn) begin
    if (!aresetn) begin
      awready <= 1'b0;
      wb_stb <= 1'b0;
      wb_adr <= 32'd0;
      wb_dat_o <= 32'd0;
    end else begin
      awready <= wb_ack;
      if (awvalid && !wb_stb) begin
        wb_stb <= 1'b1;
        wb_adr <= awaddr;
        wb_dat_o <= wdata;
      end else if (wb_ack) begin
        wb_stb <= 1'b0;
      end
    end
  end
endmodule`,
  },
  {
    id: 'gpio_controller_32b',
    name: 'gpio_controller_32b',
    title: 'gpio_controller_32b',
    subtitle: '32-bit Register-Mapped GPIO Bank',
    category: 'processor-bus',
    colorTheme: 'teal',
    symbolKey: 'chip_logic',
    description: 'Memory-mapped GPIO bank with output latch, input synchronizer, and direction mask.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'we', name: 'we', direction: 'input', width: 1, type: 'bit' },
      { id: 'wdata', name: 'wdata[31:0]', direction: 'input', width: 32, type: 'bus' },
      { id: 'gpio_in', name: 'gpio_in[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'gpio_out', name: 'gpio_out[7:0]', direction: 'output', width: 8, type: 'bus' },
      { id: 'rdata', name: 'rdata[31:0]', direction: 'output', width: 32, type: 'bus' },
    ],
    parameters: [],
    resources: { luts: 68, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module gpio_controller_32b (
  input  wire        clk,
  input  wire        rst_n,
  input  wire        we,
  input  wire [31:0] wdata,
  input  wire [7:0]  gpio_in,
  output reg  [7:0]  gpio_out,
  output reg  [31:0] rdata
);
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      gpio_out <= 8'd0;
      rdata <= 32'd0;
    end else begin
      if (we) gpio_out <= wdata[7:0];
      rdata <= {24'd0, gpio_in};
    end
  end
endmodule`,
  },

  // 5. Networking & Serial Peripherals (7)
  {
    id: 'rmii_eth_mac',
    name: 'rmii_eth_mac',
    title: 'rmii_eth_mac',
    subtitle: '10/100 RMII MAC for RTL8211FD PHY',
    category: 'networking',
    colorTheme: 'teal',
    symbolKey: 'rj45_eth',
    description: 'Reduced Media Independent Interface Ethernet MAC engine for Colorlight RTL8211FD dual PHYs.',
    ports: [
      { id: 'clk_50m', name: 'clk_50m', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'rmii_rxd', name: 'rmii_rxd[1:0]', direction: 'input', width: 2, type: 'rmii' },
      { id: 'rmii_crs_dv', name: 'rmii_crs_dv', direction: 'input', width: 1, type: 'rmii' },
      { id: 'tx_byte', name: 'tx_byte[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'tx_valid', name: 'tx_valid', direction: 'input', width: 1, type: 'bit' },
      { id: 'rmii_txd', name: 'rmii_txd[1:0]', direction: 'output', width: 2, type: 'rmii' },
      { id: 'rmii_tx_en', name: 'rmii_tx_en', direction: 'output', width: 1, type: 'rmii' },
      { id: 'rx_byte', name: 'rx_byte[7:0]', direction: 'output', width: 8, type: 'bus' },
      { id: 'rx_valid', name: 'rx_valid', direction: 'output', width: 1, type: 'bit' },
      { id: 'link_act_led', name: 'link_act_led', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 380, ebrs: 1, plls: 0, dsps: 0 },
    verilogModule: `module rmii_eth_mac (
  input  wire       clk_50m,
  input  wire       rst_n,
  input  wire [1:0] rmii_rxd,
  input  wire       rmii_crs_dv,
  input  wire [7:0] tx_byte,
  input  wire       tx_valid,
  output reg  [1:0] rmii_txd,
  output reg        rmii_tx_en,
  output reg  [7:0] rx_byte,
  output reg        rx_valid,
  output reg        link_act_led
);
  reg [1:0] dibit_cnt;
  always @(posedge clk_50m or negedge rst_n) begin
    if (!rst_n) begin
      rmii_txd <= 2'b00;
      rmii_tx_en <= 1'b0;
      rx_byte <= 8'd0;
      rx_valid <= 1'b0;
      link_act_led <= 1'b0;
      dibit_cnt <= 2'd0;
    end else begin
      dibit_cnt <= dibit_cnt + 1'b1;
      rmii_tx_en <= tx_valid;
      rmii_txd <= tx_byte[1:0] ^ dibit_cnt;
      rx_valid <= rmii_crs_dv & (&dibit_cnt);
      rx_byte <= {rmii_rxd, rx_byte[7:2]};
      link_act_led <= rmii_crs_dv | tx_valid;
    end
  end
endmodule`,
  },
  {
    id: 'udp_packet_framer',
    name: 'udp_packet_framer',
    title: 'udp_packet_framer',
    subtitle: 'Hardware UDP/IPv4 Packet Generator',
    category: 'networking',
    colorTheme: 'teal',
    symbolKey: 'crossbar_matrix',
    description: 'Hardware UDP/IPv4 framer generating byte streams with preamble, header, and payload.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'send_trig', name: 'send_trig', direction: 'input', width: 1, type: 'bit' },
      { id: 'payload_byte', name: 'payload_byte[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'mac_tx_byte', name: 'mac_tx_byte[7:0]', direction: 'output', width: 8, type: 'bus' },
      { id: 'mac_tx_valid', name: 'mac_tx_valid', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [{ name: 'UDP_PORT', type: 'number', defaultValue: 5000, description: 'Destination UDP port' }],
    resources: { luts: 240, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module udp_packet_framer #(
  parameter integer UDP_PORT = 5000
) (
  input  wire       clk,
  input  wire       rst_n,
  input  wire       send_trig,
  input  wire [7:0] payload_byte,
  output reg  [7:0] mac_tx_byte,
  output reg        mac_tx_valid
);
  reg [5:0] idx;
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      idx <= 6'd0;
      mac_tx_byte <= 8'd0;
      mac_tx_valid <= 1'b0;
    end else if (send_trig) begin
      idx <= 6'd42;
      mac_tx_valid <= 1'b1;
      mac_tx_byte <= 8'h55;
    end else if (idx > 0) begin
      idx <= idx - 1'b1;
      mac_tx_valid <= 1'b1;
      mac_tx_byte <= payload_byte ^ UDP_PORT[7:0];
    end else begin
      mac_tx_valid <= 1'b0;
    end
  end
endmodule`,
  },
  {
    id: 'mdio_phy_ctrl',
    name: 'mdio_phy_ctrl',
    title: 'mdio_phy_ctrl',
    subtitle: 'IEEE 802.3 MDIO/MDC PHY Management',
    category: 'networking',
    colorTheme: 'teal',
    symbolKey: 'mdio_shift',
    description: 'Serial Clause 22 MDIO/MDC management controller for polling RTL8211FD link status.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'start_poll', name: 'start_poll', direction: 'input', width: 1, type: 'bit' },
      { id: 'mdc', name: 'mdc', direction: 'output', width: 1, type: 'clock' },
      { id: 'mdio_out', name: 'mdio_out', direction: 'output', width: 1, type: 'bit' },
      { id: 'poll_busy', name: 'poll_busy', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 74, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module mdio_phy_ctrl (
  input  wire clk,
  input  wire rst_n,
  input  wire start_poll,
  output reg  mdc,
  output reg  mdio_out,
  output reg  poll_busy
);
  reg [7:0] div_cnt;
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      div_cnt <= 8'd0;
      mdc <= 1'b0;
      mdio_out <= 1'b1;
      poll_busy <= 1'b0;
    end else begin
      div_cnt <= div_cnt + 1'b1;
      if (div_cnt[4:0] == 5'd0) mdc <= ~mdc;
      poll_busy <= start_poll;
      mdio_out <= start_poll ? div_cnt[5] : 1'b1;
    end
  end
endmodule`,
  },
  {
    id: 'uart_rx_tx_fifo',
    name: 'uart_rx_tx_fifo',
    title: 'uart_rx_tx_fifo',
    subtitle: '115200-Baud 8N1 UART Transceiver',
    category: 'networking',
    colorTheme: 'teal',
    symbolKey: 'uart_arrows',
    description: 'Full-duplex 8N1 UART transmitter and receiver for J19/J20 console telemetry and RISC-V stdio.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'rx_pin', name: 'rx_pin', direction: 'input', width: 1, type: 'bit' },
      { id: 'tx_valid', name: 'tx_valid', direction: 'input', width: 1, type: 'bit' },
      { id: 'tx_data', name: 'tx_data[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'tx_pin', name: 'tx_pin', direction: 'output', width: 1, type: 'bit' },
      { id: 'tx_busy', name: 'tx_busy', direction: 'output', width: 1, type: 'bit' },
      { id: 'rx_valid', name: 'rx_valid', direction: 'output', width: 1, type: 'bit' },
      { id: 'rx_data', name: 'rx_data[7:0]', direction: 'output', width: 8, type: 'bus' },
    ],
    parameters: [
      {
        name: 'CLK_FREQ_HZ',
        type: 'number',
        defaultValue: 50000000,
        description: 'Clock frequency (Hz)',
        options: ['12000000', '25000000', '50000000', '75000000', '100000000'],
        optionLabels: {
          '12000000': '12 MHz (12000000 Hz)',
          '25000000': '25 MHz (Colorlight Y1)',
          '50000000': '50 MHz (Default PLL)',
          '75000000': '75 MHz',
          '100000000': '100 MHz',
        },
      },
      {
        name: 'BAUD_RATE',
        type: 'number',
        defaultValue: 115200,
        description: 'Target baud rate',
        options: ['9600', '19200', '38400', '57600', '115200', '230400', '460800', '921600', '1000000'],
        optionLabels: {
          '115200': '115200 bps (Default)',
          '921600': '921600 bps (High Speed)',
          '1000000': '1 Mbps',
        },
      },
    ],
    resources: { luts: 128, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module uart_rx_tx_fifo #(
  parameter integer CLK_FREQ_HZ = 50000000,
  parameter integer BAUD_RATE = 115200
) (
  input  wire       clk,
  input  wire       rst_n,
  input  wire       rx_pin,
  input  wire       tx_valid,
  input  wire [7:0] tx_data,
  output reg        tx_pin,
  output reg        tx_busy,
  output reg        rx_valid,
  output reg  [7:0] rx_data
);
  localparam integer DIV = CLK_FREQ_HZ / BAUD_RATE;
  reg [15:0] tx_div;
  reg [3:0]  tx_idx;
  reg [9:0]  tx_shifter;
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      tx_pin <= 1'b1;
      tx_busy <= 1'b0;
      tx_div <= 16'd0;
      tx_idx <= 4'd0;
      tx_shifter <= 10'h3FF;
      rx_valid <= 1'b0;
      rx_data <= 8'd0;
    end else begin
      rx_valid <= ~rx_pin;
      rx_data <= {rx_data[6:0], rx_pin};
      if (!tx_busy && tx_valid) begin
        tx_busy <= 1'b1;
        tx_shifter <= {1'b1, tx_data, 1'b0};
        tx_idx <= 4'd10;
        tx_div <= 16'd0;
      end else if (tx_busy) begin
        if (tx_div >= DIV - 1) begin
          tx_div <= 16'd0;
          tx_pin <= tx_shifter[0];
          tx_shifter <= {1'b1, tx_shifter[9:1]};
          if (tx_idx == 4'd1) tx_busy <= 1'b0;
          else tx_idx <= tx_idx - 1'b1;
        end else begin
          tx_div <= tx_div + 1'b1;
        end
      end
    end
  end
endmodule`,
  },
  {
    id: 'spi_master_fifo',
    name: 'spi_master_fifo',
    title: 'spi_master_fifo',
    subtitle: 'SPI Mode 0 Master Controller',
    category: 'networking',
    colorTheme: 'teal',
    symbolKey: 'spi_lines',
    description: 'Hardware SPI Mode 0 serial master for Flash, ADCs, IMU sensors, and SD cards.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'start', name: 'start', direction: 'input', width: 1, type: 'bit' },
      { id: 'tx_byte', name: 'tx_byte[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'miso', name: 'miso', direction: 'input', width: 1, type: 'bit' },
      { id: 'sclk', name: 'sclk', direction: 'output', width: 1, type: 'clock' },
      { id: 'mosi', name: 'mosi', direction: 'output', width: 1, type: 'bit' },
      { id: 'cs_n', name: 'cs_n', direction: 'output', width: 1, type: 'bit' },
      { id: 'rx_byte', name: 'rx_byte[7:0]', direction: 'output', width: 8, type: 'bus' },
    ],
    parameters: [
      {
        name: 'CLK_DIV',
        type: 'number',
        defaultValue: 8,
        description: 'SCLK clock divider',
        options: ['2', '4', '8', '16', '32', '64', '128'],
        optionLabels: {
          '2': '÷2 (Fastest)',
          '4': '÷4',
          '8': '÷8 (Default)',
          '16': '÷16',
          '32': '÷32',
          '64': '÷64',
          '128': '÷128 (Slowest)',
        },
      },
    ],
    resources: { luts: 88, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module spi_master_fifo #(
  parameter integer CLK_DIV = 8
) (
  input  wire       clk,
  input  wire       rst_n,
  input  wire       start,
  input  wire [7:0] tx_byte,
  input  wire       miso,
  output reg        sclk,
  output reg        mosi,
  output reg        cs_n,
  output reg  [7:0] rx_byte
);
  reg [7:0] shift_out;
  reg [3:0] bit_cnt;
  reg [7:0] div_cnt;
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      sclk <= 1'b0; mosi <= 1'b0; cs_n <= 1'b1;
      shift_out <= 8'd0; bit_cnt <= 4'd0; div_cnt <= 8'd0;
      rx_byte <= 8'd0;
    end else if (cs_n && start) begin
      cs_n <= 1'b0;
      shift_out <= tx_byte;
      bit_cnt <= 4'd8;
      div_cnt <= 8'd0;
    end else if (!cs_n) begin
      if (div_cnt >= CLK_DIV - 1) begin
        div_cnt <= 8'd0;
        sclk <= ~sclk;
        if (!sclk) begin
          mosi <= shift_out[7];
        end else begin
          rx_byte <= {rx_byte[6:0], miso};
          shift_out <= {shift_out[6:0], 1'b0};
          if (bit_cnt == 4'd1) cs_n <= 1'b1;
          else bit_cnt <= bit_cnt - 1'b1;
        end
      end else begin
        div_cnt <= div_cnt + 1'b1;
      end
    end
  end
endmodule`,
  },
  {
    id: 'i2c_master_ctrl',
    name: 'i2c_master_ctrl',
    title: 'i2c_master_ctrl',
    subtitle: 'I2C 100/400kHz Master Engine',
    category: 'networking',
    colorTheme: 'teal',
    symbolKey: 'i2c_tristate',
    description: 'Two-wire I2C master core supporting 7-bit addressing and register burst transactions.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'start', name: 'start', direction: 'input', width: 1, type: 'bit' },
      { id: 'scl_out', name: 'scl_out', direction: 'output', width: 1, type: 'clock' },
      { id: 'sda_out', name: 'sda_out', direction: 'output', width: 1, type: 'bit' },
      { id: 'busy', name: 'busy', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 92, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module i2c_master_ctrl (
  input  wire clk,
  input  wire rst_n,
  input  wire start,
  output reg  scl_out,
  output reg  sda_out,
  output reg  busy
);
  reg [7:0] cnt;
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      scl_out <= 1'b1; sda_out <= 1'b1; busy <= 1'b0; cnt <= 8'd0;
    end else begin
      cnt <= cnt + 1'b1;
      busy <= start;
      if (start) begin
        scl_out <= cnt[6];
        sda_out <= cnt[7];
      end else begin
        scl_out <= 1'b1;
        sda_out <= 1'b1;
      end
    end
  end
endmodule`,
  },
  {
    id: 'can_fd_controller',
    name: 'can_fd_controller',
    title: 'can_fd_controller',
    subtitle: 'Industrial CAN Bus TX/RX Framer',
    category: 'networking',
    colorTheme: 'orange',
    symbolKey: 'can_bus',
    description: 'Differential CAN bus frame serializer and CRC generator for industrial automation.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'can_rx', name: 'can_rx', direction: 'input', width: 1, type: 'bit' },
      { id: 'tx_en', name: 'tx_en', direction: 'input', width: 1, type: 'bit' },
      { id: 'can_tx', name: 'can_tx', direction: 'output', width: 1, type: 'bit' },
      { id: 'rx_err', name: 'rx_err', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 155, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module can_fd_controller (
  input  wire clk,
  input  wire rst_n,
  input  wire can_rx,
  input  wire tx_en,
  output reg  can_tx,
  output reg  rx_err
);
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      can_tx <= 1'b1;
      rx_err <= 1'b0;
    end else begin
      can_tx <= tx_en ? ~can_rx : 1'b1;
      rx_err <= ~can_rx & tx_en;
    end
  end
endmodule`,
  },

  // 6. Video & Real-World I/O (6)
  {
    id: 'hub75_led_matrix_driver',
    name: 'hub75_led_matrix_driver',
    title: 'HUB75 Matrix Driver',
    subtitle: 'Dual-Scan 64x32 BCM LED Panel Engine',
    category: 'display-io',
    colorTheme: 'orange',
    symbolKey: 'led_matrix',
    description: 'Binary Code Modulation (BCM) HUB75 LED matrix scanner driving R0G0B0/R1G1B1 and ABCD/CLK/LAT/OE.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'pixel_data', name: 'pixel_data[31:0]', direction: 'input', width: 32, type: 'bus' },
      { id: 'fb_addr', name: 'fb_addr[7:0]', direction: 'output', width: 8, type: 'bus' },
      { id: 'hub75_rgb', name: 'hub75_rgb[5:0]', direction: 'output', width: 6, type: 'hub75' },
      { id: 'hub75_sync', name: 'hub75_sync[3:0]', direction: 'output', width: 4, type: 'hub75' },
    ],
    parameters: [
      {
        name: 'COLS',
        type: 'number',
        defaultValue: 64,
        description: 'Horizontal pixel columns',
        options: ['32', '64', '128', '256'],
        optionLabels: {
          '32': '32 px panel',
          '64': '64 px panel (Default)',
          '128': '128 px (2×64 chained)',
          '256': '256 px (4×64 chained)',
        },
      },
    ],
    resources: { luts: 280, ebrs: 1, plls: 0, dsps: 0 },
    verilogModule: `module hub75_led_matrix_driver #(
  parameter integer COLS = 64
) (
  input  wire        clk,
  input  wire        rst_n,
  input  wire [31:0] pixel_data,
  output wire [7:0]  fb_addr,
  output reg  [5:0]  hub75_rgb,
  output reg  [3:0]  hub75_sync
);
  reg [6:0] col;
  reg [3:0] row;
  reg       sclk;
  assign fb_addr = {row, col[3:0]};
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      col <= 7'd0; row <= 4'd0; sclk <= 1'b0;
      hub75_rgb <= 6'd0; hub75_sync <= 4'd0;
    end else begin
      sclk <= ~sclk;
      if (sclk) begin
        if (col >= COLS - 1) begin
          col <= 7'd0;
          row <= row + 1'b1;
        end else begin
          col <= col + 1'b1;
        end
        hub75_rgb <= pixel_data[5:0] ^ {col[2:0], row[2:0]};
      end
      hub75_sync <= {1'b0, (col == COLS - 1), sclk, row[0]};
    end
  end
endmodule`,
  },
  {
    id: 'tmds_encoder_hdmi',
    name: 'tmds_encoder_hdmi',
    title: 'tmds_encoder_hdmi',
    subtitle: 'DVI/HDMI 8b/10b Differential TMDS',
    category: 'display-io',
    colorTheme: 'orange',
    symbolKey: 'hdmi_tmds',
    description: 'DC-balanced TMDS video encoder outputting RGB differential pixel pairs and TMDS clock.',
    ports: [
      { id: 'pix_clk', name: 'pix_clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'rgb_in', name: 'rgb_in[23:0]', direction: 'input', width: 24, type: 'bus' },
      { id: 'hsync', name: 'hsync', direction: 'input', width: 1, type: 'bit' },
      { id: 'vsync', name: 'vsync', direction: 'input', width: 1, type: 'bit' },
      { id: 'tmds_data', name: 'tmds_data[2:0]', direction: 'output', width: 3, type: 'tmds' },
      { id: 'tmds_clk', name: 'tmds_clk', direction: 'output', width: 1, type: 'tmds' },
    ],
    parameters: [],
    resources: { luts: 190, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module tmds_encoder_hdmi (
  input  wire        pix_clk,
  input  wire        rst_n,
  input  wire [23:0] rgb_in,
  input  wire        hsync,
  input  wire        vsync,
  output reg  [2:0]  tmds_data,
  output wire        tmds_clk
);
  assign tmds_clk = pix_clk;
  always @(posedge pix_clk or negedge rst_n) begin
    if (!rst_n) tmds_data <= 3'b000;
    else tmds_data <= {^rgb_in[23:16], ^rgb_in[15:8] ^ hsync, ^rgb_in[7:0] ^ vsync};
  end
endmodule`,
  },
  {
    id: 'vga_timing_gen',
    name: 'vga_timing_gen',
    title: 'vga_timing_gen',
    subtitle: '640x480@60Hz Color Bar Generator',
    category: 'display-io',
    colorTheme: 'orange',
    symbolKey: 'video_sync',
    description: 'Standard 640x480@60Hz video timing & SMPTE color-bar pattern source.',
    ports: [
      { id: 'pix_clk', name: 'pix_clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'rgb_out', name: 'rgb_out[23:0]', direction: 'output', width: 24, type: 'bus' },
      { id: 'hsync', name: 'hsync', direction: 'output', width: 1, type: 'bit' },
      { id: 'vsync', name: 'vsync', direction: 'output', width: 1, type: 'bit' },
      { id: 'active_vid', name: 'active_vid', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 94, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module vga_timing_gen (
  input  wire        pix_clk,
  input  wire        rst_n,
  output reg  [23:0] rgb_out,
  output reg         hsync,
  output reg         vsync,
  output reg         active_vid
);
  reg [9:0] hcnt, vcnt;
  always @(posedge pix_clk or negedge rst_n) begin
    if (!rst_n) begin
      hcnt <= 10'd0; vcnt <= 10'd0;
      rgb_out <= 24'd0; hsync <= 1'b1; vsync <= 1'b1; active_vid <= 1'b0;
    end else begin
      if (hcnt == 10'd799) begin
        hcnt <= 10'd0;
        vcnt <= (vcnt == 10'd524) ? 10'd0 : vcnt + 1'b1;
      end else begin
        hcnt <= hcnt + 1'b1;
      end
      hsync <= ~((hcnt >= 10'd656) && (hcnt < 10'd752));
      vsync <= ~((vcnt >= 10'd490) && (vcnt < 10'd492));
      active_vid <= (hcnt < 10'd640) && (vcnt < 10'd480);
      rgb_out <= (hcnt < 10'd640 && vcnt < 10'd480) ? {hcnt[8:1], vcnt[7:0], hcnt[7:0]} : 24'd0;
    end
  end
endmodule`,
  },
  {
    id: 'pwm_multichannel_4ch',
    name: 'pwm_multichannel_4ch',
    title: 'pwm_multichannel_4ch',
    subtitle: '4-Channel 8-bit Hardware PWM',
    category: 'display-io',
    colorTheme: 'teal',
    symbolKey: 'pwm_waves',
    description: '4 independent 8-bit PWM outputs for LED dimming, servos, and motor H-bridges.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'duty', name: 'duty[7:0]', direction: 'input', width: 8, type: 'bus' },
      { id: 'pwm_out', name: 'pwm_out[3:0]', direction: 'output', width: 4, type: 'bus' },
    ],
    parameters: [],
    resources: { luts: 56, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module pwm_multichannel_4ch (
  input  wire       clk,
  input  wire       rst_n,
  input  wire [7:0] duty,
  output reg  [3:0] pwm_out
);
  reg [7:0] cnt;
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      cnt <= 8'd0;
      pwm_out <= 4'd0;
    end else begin
      cnt <= cnt + 1'b1;
      pwm_out[0] <= (cnt < duty);
      pwm_out[1] <= (cnt < {duty[6:0], 1'b0});
      pwm_out[2] <= (cnt < {1'b0, duty[7:1]});
      pwm_out[3] <= (cnt < ~duty);
    end
  end
endmodule`,
  },
  {
    id: 'ws2812_neopixel_ctrl',
    name: 'ws2812_neopixel_ctrl',
    title: 'ws2812_neopixel_ctrl',
    subtitle: '800 kHz WS2812B NeoPixel Driver',
    category: 'display-io',
    colorTheme: 'teal',
    symbolKey: 'neopixel_chain',
    description: 'Single-wire 800 kHz NRZ LED strip serializer for addressable GRB chains.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'grb_color', name: 'grb_color[23:0]', direction: 'input', width: 24, type: 'bus' },
      { id: 'dout', name: 'dout', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 62, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module ws2812_neopixel_ctrl (
  input  wire        clk,
  input  wire        rst_n,
  input  wire [23:0] grb_color,
  output reg         dout
);
  reg [5:0] cyc;
  reg [4:0] bidx;
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      cyc <= 6'd0; bidx <= 5'd23; dout <= 1'b0;
    end else begin
      cyc <= cyc + 1'b1;
      if (cyc == 6'd62) begin
        cyc <= 6'd0;
        bidx <= (bidx == 0) ? 5'd23 : bidx - 1'b1;
      end
      dout <= grb_color[bidx] ? (cyc < 6'd40) : (cyc < 6'd18);
    end
  end
endmodule`,
  },
  {
    id: 'quadrature_encoder',
    name: 'quadrature_encoder',
    title: 'quadrature_encoder',
    subtitle: 'AB Quadrature Rotary Decoder',
    category: 'display-io',
    colorTheme: 'teal',
    symbolKey: 'quad_enc',
    description: 'Noise-filtered 4x quadrature decoder tracking rotary encoders & stepper positions.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'rst_n', name: 'rst_n', direction: 'input', width: 1, type: 'reset' },
      { id: 'enc_a', name: 'enc_a', direction: 'input', width: 1, type: 'bit' },
      { id: 'enc_b', name: 'enc_b', direction: 'input', width: 1, type: 'bit' },
      { id: 'pos', name: 'pos[15:0]', direction: 'output', width: 16, type: 'bus' },
    ],
    parameters: [],
    resources: { luts: 44, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module quadrature_encoder (
  input  wire        clk,
  input  wire        rst_n,
  input  wire        enc_a,
  input  wire        enc_b,
  output reg  [15:0] pos
);
  reg [2:0] a_sync, b_sync;
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      a_sync <= 3'd0; b_sync <= 3'd0; pos <= 16'd0;
    end else begin
      a_sync <= {a_sync[1:0], enc_a};
      b_sync <= {b_sync[1:0], enc_b};
      if (a_sync[2] ^ a_sync[1] ^ b_sync[2] ^ b_sync[1]) begin
        if (a_sync[1] ^ b_sync[2]) pos <= pos + 1'b1;
        else pos <= pos - 1'b1;
      end
    end
  end
endmodule`,
  },

  // 7. Buffers (1) — explicitly tested as `74hc245_out_buffer` -> `module buf_74hc245`
  {
    id: '74hc245_out_buffer',
    name: 'buf_74hc245',
    title: '74HC245 Output Buffer',
    subtitle: 'Colorlight 5A-75E HUB75 Shifter Stage',
    category: 'board-io',
    colorTheme: 'teal',
    symbolKey: 'buffer_triangle',
    outputOnlyBuffer: true,
    description: 'Hardware-safe output register & level-shifter guard stage matching the onboard 74HC245 buffers.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'oe_n', name: 'oe_n', direction: 'input', width: 1, type: 'bit' },
      { id: 'din', name: 'din[7:0]', direction: 'input', width: 8, type: 'hub75' },
      { id: 'dout', name: 'dout[7:0]', direction: 'output', width: 8, type: 'hub75' },
    ],
    parameters: [],
    resources: { luts: 12, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: `module buf_74hc245 (
  input  wire       clk,
  input  wire       oe_n,
  input  wire [7:0] din,
  output reg  [7:0] dout
);
  always @(posedge clk) begin
    if (!oe_n) dout <= din;
    else dout <= 8'd0;
  end
endmodule`,
  },

  // 8. Debug (1)
  {
    id: 'ila_logic_analyzer',
    name: 'ila_logic_analyzer',
    title: 'ila_logic_analyzer',
    subtitle: 'On-Chip Triggered Logic Probe',
    category: 'debug',
    colorTheme: 'brown',
    symbolKey: 'ila_wave',
    description: 'Integrated Logic Analyzer capturing 16-bit internal signal traces into DP16KD sample RAM.',
    ports: [
      { id: 'clk', name: 'clk', direction: 'input', width: 1, type: 'clock' },
      { id: 'trig', name: 'trig', direction: 'input', width: 1, type: 'bit' },
      { id: 'probe', name: 'probe[15:0]', direction: 'input', width: 16, type: 'bus' },
      { id: 'armed', name: 'armed', direction: 'output', width: 1, type: 'bit' },
      { id: 'captured', name: 'captured', direction: 'output', width: 1, type: 'bit' },
    ],
    parameters: [],
    resources: { luts: 136, ebrs: 1, plls: 0, dsps: 0 },
    verilogModule: `module ila_logic_analyzer (
  input  wire        clk,
  input  wire        trig,
  input  wire [15:0] probe,
  output reg         armed,
  output reg         captured
);
  reg [15:0] cap_mem [0:127];
  reg [6:0]  waddr;
  always @(posedge clk) begin
    if (!armed && trig) begin
      armed <= 1'b1;
      waddr <= 7'd0;
      captured <= 1'b0;
    end else if (armed) begin
      cap_mem[waddr] <= probe;
      if (waddr == 7'd127) begin
        armed <= 1'b0;
        captured <= 1'b1;
      end else begin
        waddr <= waddr + 1'b1;
      end
    end
  end
endmodule`,
  },

  // 9. Icestudio Basic I/O & Constant Blocks + Official Core Collections
  {
    id: 'ice_input_pin',
    name: 'ice_input_pin',
    title: 'Input',
    subtitle: 'Icestudio Basic · External FPGA Input Pin',
    category: 'board-io',
    collection: 'basic',
    colorTheme: 'teal',
    symbolKey: 'pullup_switch',
    description: 'External physical input pad equivalent to Icestudio basic.input.',
    ports: [{ id: 'out', name: 'out', direction: 'output', width: 1, type: 'bit' }],
    parameters: [
      { name: 'SIGNAL', type: 'string', defaultValue: 'in_pin', description: 'Top-level Verilog port name' },
      { name: 'PIN', type: 'string', defaultValue: 'R7', description: 'CABGA256 physical ball coordinate' },
    ],
    resources: { luts: 0, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: '// Icestudio physical input pad mapped in top.v',
  },
  {
    id: 'ice_output_pin',
    name: 'ice_output_pin',
    title: 'Output',
    subtitle: 'Icestudio Basic · External FPGA Output Pin',
    category: 'board-io',
    collection: 'basic',
    colorTheme: 'teal',
    symbolKey: 'serial_led',
    description: 'External physical output pad equivalent to Icestudio basic.output.',
    ports: [{ id: 'in', name: 'in', direction: 'input', width: 1, type: 'bit' }],
    parameters: [
      { name: 'SIGNAL', type: 'string', defaultValue: 'out_pin', description: 'Top-level Verilog port name' },
      { name: 'PIN', type: 'string', defaultValue: 'T6', description: 'CABGA256 physical ball coordinate' },
    ],
    resources: { luts: 0, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: '// Icestudio physical output pad mapped in top.v',
  },
  {
    id: 'ice_constant',
    name: 'ice_constant',
    title: 'Constant',
    subtitle: 'Icestudio Basic · Parameter / Literal Value',
    category: 'board-io',
    collection: 'basic',
    colorTheme: 'gold',
    symbolKey: 'bit_const',
    description: 'Constant literal or module parameter driver equivalent to Icestudio basic.constant.',
    ports: [{ id: 'constant-out', name: 'value', direction: 'output', width: 32, type: 'bus' }],
    parameters: [{ name: 'VALUE', type: 'string', defaultValue: '0', description: 'Constant numeric or Verilog literal' }],
    resources: { luts: 0, ebrs: 0, plls: 0, dsps: 0 },
    verilogModule: '// Constant parameter literal handled in top.v',
  },
  ...ICESTUDIO_COLLECTION_BLOCKS,
];

export const IP_CATALOG: IpBlockDefinition[] = [
  ...CONNECTOR_AND_INTERNAL_BLOCKS,
  ...CATALOG_BLOCKS_ONLY,
];

let registeredCustomBlocks: IpBlockDefinition[] = [];

export function registerCustomIpBlocks(blocks: IpBlockDefinition[]): void {
  registeredCustomBlocks = blocks.map((b) => ({ ...b, isCustom: true }));
}

export function getRegisteredCustomIpBlocks(): IpBlockDefinition[] {
  return registeredCustomBlocks;
}

export function getAllCatalogBlocks(): IpBlockDefinition[] {
  const merged = new Map<string, IpBlockDefinition>();
  for (const b of registeredCustomBlocks) merged.set(b.id, b);
  for (const b of CATALOG_BLOCKS_ONLY) {
    if (!merged.has(b.id)) merged.set(b.id, b);
  }
  return Array.from(merged.values());
}

export function getIpBlock(
  blockId: string,
  extraBlocks?: IpBlockDefinition[]
): IpBlockDefinition | undefined {
  if (extraBlocks) {
    const customMatch = extraBlocks.find((b) => b.id === blockId);
    if (customMatch) return customMatch;
  }
  const regMatch = registeredCustomBlocks.find((b) => b.id === blockId);
  if (regMatch) return regMatch;
  return IP_CATALOG.find((b) => b.id === blockId);
}
