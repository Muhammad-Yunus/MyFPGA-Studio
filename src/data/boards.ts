import { BoardRevision, PinAssignment } from '../types/fpga';

export interface Hub75Header {
  id: string;
  pins: {
    r0: string;
    g0: string;
    b0: string;
    r1: string;
    g1: string;
    b1: string;
    a: string;
    b: string;
    c: string;
    d: string;
    e: string;
    clk: string;
    lat: string;
    oe: string;
  };
}

export interface GpioHeaderPin {
  label: string;
  pin: string;
  role: 'io' | 'gnd' | 'vcc';
  note?: string;
}

export interface JtagHeaderPin {
  header: string;
  signal: 'TCK' | 'TMS' | 'TDI' | 'TDO' | '3.3V' | 'GND';
  note: string;
}

export interface ColorlightBoardSpec {
  revision: BoardRevision;
  label: string;
  fpgaPart: string;
  package: string;
  speedGrade: string;
  oscPin: string;
  oscFreqMhz: number;
  led1Pin: string;
  key1Pin: string;
  phyModel: string;
  sdramModel: string;
  spiFlashModel: string;
  hub75Headers: Hub75Header[];
  j19Pins: GpioHeaderPin[];
  j20Pins: GpioHeaderPin[];
  jtagPins: JtagHeaderPin[];
  notes: string;
}

// Verified 1:1 against https://github.com/q3k/chubby75/blob/master/5a-75e/hardware_V6.0.md (V6.0 / V8.0 / V8.2)
const V60_HUB75_HEADERS: Hub75Header[] = [
  {
    id: 'J1',
    pins: { r0: 'C4', g0: 'D4', b0: 'E4', r1: 'D3', g1: 'E3', b1: 'F4', a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4' },
  },
  {
    id: 'J2',
    pins: { r0: 'F3', g0: 'F5', b0: 'G3', r1: 'G4', g1: 'H3', b1: 'H4', a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4' },
  },
  {
    id: 'J3',
    pins: { r0: 'G5', g0: 'H5', b0: 'J5', r1: 'J4', g1: 'B1', b1: 'C2', a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4' },
  },
  {
    id: 'J4',
    pins: { r0: 'C1', g0: 'D1', b0: 'E2', r1: 'E1', g1: 'F2', b1: 'F1', a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4' },
  },
  {
    id: 'J5',
    pins: { r0: 'G2', g0: 'G1', b0: 'H2', r1: 'K5', g1: 'K4', b1: 'L3', a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4' },
  },
  {
    id: 'J6',
    pins: { r0: 'L4', g0: 'L5', b0: 'P2', r1: 'R2', g1: 'T2', b1: 'R3', a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4' },
  },
  {
    id: 'J7',
    pins: { r0: 'T3', g0: 'R4', b0: 'M5', r1: 'P5', g1: 'N6', b1: 'N7', a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4' },
  },
  {
    id: 'J8',
    pins: { r0: 'P7', g0: 'M7', b0: 'P8', r1: 'R8', g1: 'M8', b1: 'M9', a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4' },
  },
  {
    id: 'J9',
    pins: { r0: 'P11', g0: 'N11', b0: 'M11', r1: 'T13', g1: 'R12', b1: 'R13', a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4' },
  },
  {
    id: 'J10',
    pins: { r0: 'R14', g0: 'T14', b0: 'D16', r1: 'C15', g1: 'C16', b1: 'B16', a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4' },
  },
  {
    id: 'J11',
    pins: { r0: 'B15', g0: 'C14', b0: 'T15', r1: 'P15', g1: 'R15', b1: 'P12', a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4' },
  },
  {
    id: 'J12',
    pins: { r0: 'P13', g0: 'N12', b0: 'N13', r1: 'M12', g1: 'P14', b1: 'N14', a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4' },
  },
  {
    id: 'J13',
    pins: { r0: 'H15', g0: 'H14', b0: 'G16', r1: 'F16', g1: 'G15', b1: 'F15', a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4' },
  },
  {
    id: 'J14',
    pins: { r0: 'E15', g0: 'E16', b0: 'L12', r1: 'L13', g1: 'M14', b1: 'L14', a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4' },
  },
  {
    id: 'J15',
    pins: { r0: 'J13', g0: 'K13', b0: 'J12', r1: 'H13', g1: 'H12', b1: 'G12', a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4' },
  },
  {
    id: 'J16',
    pins: { r0: 'G14', g0: 'G13', b0: 'F12', r1: 'F13', g1: 'F14', b1: 'E14', a: 'N5', b: 'N3', c: 'P3', d: 'P4', e: 'N4', clk: 'M3', lat: 'N1', oe: 'M4' },
  },
];

// Verified 1:1 against https://github.com/q3k/chubby75/blob/master/5a-75e/hardware_V7.1.md
const V71_HUB75_HEADERS: Hub75Header[] = [
  {
    id: 'J1',
    pins: { r0: 'F3', g0: 'F1', b0: 'G3', r1: 'G2', g1: 'H3', b1: 'H5', a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12' },
  },
  {
    id: 'J2',
    pins: { r0: 'G4', g0: 'G5', b0: 'J2', r1: 'H2', g1: 'J1', b1: 'J3', a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12' },
  },
  {
    id: 'J3',
    pins: { r0: 'J4', g0: 'K3', b0: 'G1', r1: 'K4', g1: 'C2', b1: 'E3', a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12' },
  },
  {
    id: 'J4',
    pins: { r0: 'C1', g0: 'A3', b0: 'F4', r1: 'E1', g1: 'F5', b1: 'D1', a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12' },
  },
  {
    id: 'J5',
    pins: { r0: 'H4', g0: 'K5', b0: 'P1', r1: 'R1', g1: 'L5', b1: 'F2', a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12' },
  },
  {
    id: 'J6',
    pins: { r0: 'N3', g0: 'M4', b0: 'T4', r1: 'R5', g1: 'R3', b1: 'N4', a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12' },
  },
  {
    id: 'J7',
    pins: { r0: 'P4', g0: 'R2', b0: 'M8', r1: 'M9', g1: 'T6', b1: 'R6', a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12' },
  },
  {
    id: 'J8',
    pins: { r0: 'R8', g0: 'R7', b0: 'P8', r1: 'P7', g1: 'N7', b1: 'M7', a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12' },
  },
  {
    id: 'J9',
    pins: { r0: 'M11', g0: 'N11', b0: 'P12', r1: 'K15', g1: 'N12', b1: 'L16', a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12' },
  },
  {
    id: 'J10',
    pins: { r0: 'T13', g0: 'N14', b0: 'M14', r1: 'P16', g1: 'T15', b1: 'L14', a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12' },
  },
  {
    id: 'J11',
    pins: { r0: 'K16', g0: 'J15', b0: 'J16', r1: 'J12', g1: 'H15', b1: 'G16', a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12' },
  },
  {
    id: 'J12',
    pins: { r0: 'P15', g0: 'L12', b0: 'L13', r1: 'D14', g1: 'R16', b1: 'E16', a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12' },
  },
  {
    id: 'J13',
    pins: { r0: 'H13', g0: 'J13', b0: 'H12', r1: 'G14', g1: 'H14', b1: 'G15', a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12' },
  },
  {
    id: 'J14',
    pins: { r0: 'E14', g0: 'D16', b0: 'C15', r1: 'B15', g1: 'C16', b1: 'C14', a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12' },
  },
  {
    id: 'J15',
    pins: { r0: 'A15', g0: 'F16', b0: 'A14', r1: 'E13', g1: 'B14', b1: 'A13', a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12' },
  },
  {
    id: 'J16',
    pins: { r0: 'G13', g0: 'G12', b0: 'E15', r1: 'F14', g1: 'F13', b1: 'C13', a: 'L2', b: 'K1', c: 'J5', d: 'K2', e: 'F15', clk: 'B16', lat: 'J14', oe: 'F12' },
  },
];

const buildJ19Pins = (ledPin: string, keyPin: string): GpioHeaderPin[] => [
  { label: 'DATA_LED-', pin: ledPin, role: 'io', note: `J19 Pin 1 · DATA_LED- (Active Low, ${ledPin})` },
  { label: '3.3V', pin: '3V3', role: 'vcc', note: 'J19 Pin 2 · LED+/3.3V Supply' },
  { label: 'PWR_LED-', pin: 'PWR', role: 'gnd', note: 'J19 Pin 3 · Power LED Cathode' },
  { label: 'KEY+', pin: keyPin, role: 'io', note: `J19 Pin 4 · Pushbutton KEY+ (Active Low, ${keyPin})` },
  { label: 'GND', pin: 'GND', role: 'gnd', note: 'J19 Pin 5 · KEY-/GND Reference' },
];

const J20_LEGACY: GpioHeaderPin[] = [
  { label: 'TCK', pin: 'J27', role: 'io', note: 'JTAG J27 · TCK' },
  { label: 'TMS', pin: 'J31', role: 'io', note: 'JTAG J31 · TMS' },
  { label: 'TDI', pin: 'J32', role: 'io', note: 'JTAG J32 · TDI' },
  { label: 'TDO', pin: 'J30', role: 'io', note: 'JTAG J30 · TDO' },
  { label: '3V3', pin: '3V3', role: 'vcc', note: 'J33 · 3.3V Rail' },
];

const JTAG_HEADER_PINS: JtagHeaderPin[] = [
  { header: 'J27', signal: 'TCK', note: '2×2 JTAG Header near SPI Flash (U31)' },
  { header: 'J31', signal: 'TMS', note: '2×2 JTAG Header near SPI Flash (U31)' },
  { header: 'J32', signal: 'TDI', note: '2×2 JTAG Header near SPI Flash (U31)' },
  { header: 'J30', signal: 'TDO', note: '2×2 JTAG Header near SPI Flash (U31)' },
  { header: 'J33', signal: '3.3V', note: '2-pin Power Header near Ethernet Magnetics (T1)' },
  { header: 'J34', signal: 'GND', note: '2-pin Power Header near Ethernet Magnetics (T1)' },
];

export const COLORLIGHT_BOARDS: Record<BoardRevision, ColorlightBoardSpec> = {
  'v6.0': {
    revision: 'v6.0',
    label: 'Colorlight 5A-75E v6.0',
    fpgaPart: 'LFE5U-25F-6BG256C',
    package: 'CABGA256',
    speedGrade: '6',
    oscPin: 'P6',
    oscFreqMhz: 25,
    led1Pin: 'T6',
    key1Pin: 'R7',
    phyModel: '2× Realtek RTL8211FD Dual GbE PHY',
    sdramModel: '1× ESMT M12L64322A-5T (2M×32 SDRAM)',
    spiFlashModel: 'Winbond 25Q32JVSIQ (32 Mbit)',
    hub75Headers: V60_HUB75_HEADERS,
    j19Pins: buildJ19Pins('T6', 'R7'),
    j20Pins: J20_LEGACY,
    jtagPins: JTAG_HEADER_PINS,
    notes:
      'V6.0 hardware per q3k/chubby75: Top edge J8–J1, bottom edge J9–J16. All 16 HUB75 ports route via 23× 74HC245T 3.3V→5V buffers (output-only unless modified). Shared A/B/C/D/E/CLK/STB/OE fan out across J1–J16; JTAG is 2×2 (J27/J30/J31/J32) near U31 + 2-pin J33/J34 (3.3V/GND).',
  },
  'v7.1': {
    revision: 'v7.1',
    label: 'Colorlight 5A-75E v7.1',
    fpgaPart: 'LFE5U-25F-6BG256C',
    package: 'CABGA256',
    speedGrade: '6',
    oscPin: 'P6',
    oscFreqMhz: 25,
    led1Pin: 'P11',
    key1Pin: 'M13',
    phyModel: '2× Broadcom B50612D Dual GbE PHY',
    sdramModel: '2× ESMT M12L16161A-5T (1M×32 SDRAM)',
    spiFlashModel: 'Winbond 25Q32JVSIQ (32 Mbit)',
    hub75Headers: V71_HUB75_HEADERS,
    j19Pins: buildJ19Pins('P11', 'M13'),
    j20Pins: J20_LEGACY,
    jtagPins: JTAG_HEADER_PINS,
    notes:
      'V7.1 hardware per q3k/chubby75: Broadcom B50612D PHYs, dual M12L16161A SDRAMs, LED (DATA_LED-) at P11, KEY+ at M13, and revised J1–J16 HUB75 pinout (shared A=L2, B=K1, C=J5, D=K2, E=F15, CLK=B16, STB=J14, OE=F12).',
  },
  'v8.0': {
    revision: 'v8.0',
    label: 'Colorlight 5A-75E v8.0',
    fpgaPart: 'LFE5U-25F-6BG256C',
    package: 'CABGA256',
    speedGrade: '6',
    oscPin: 'P6',
    oscFreqMhz: 25,
    led1Pin: 'T6',
    key1Pin: 'R7',
    phyModel: '2× Realtek RTL8211FD Dual GbE PHY',
    sdramModel: '1× ESMT M12L64322A-5T (2M×32 SDRAM)',
    spiFlashModel: 'Winbond 25Q32JVSIQ (32 Mbit)',
    hub75Headers: V60_HUB75_HEADERS,
    j19Pins: buildJ19Pins('T6', 'R7'),
    j20Pins: J20_LEGACY,
    jtagPins: JTAG_HEADER_PINS,
    notes:
      'V8.0 shares the V6.0 pinout (q3k/chubby75 hardware_V6.0.md): 25 MHz clock P6, LED1 T6, KEY1 R7, top edge J8–J1, bottom edge J9–J16.',
  },
  'v8.2': {
    revision: 'v8.2',
    label: 'Colorlight 5A-75E v8.2',
    fpgaPart: 'LFE5U-25F-6BG256C',
    package: 'CABGA256',
    speedGrade: '6',
    oscPin: 'P6',
    oscFreqMhz: 25,
    led1Pin: 'T6',
    key1Pin: 'M13',
    phyModel: '2× Realtek RTL8211FD Dual GbE PHY',
    sdramModel: '1× ESMT M12L64322A-5T (2M×32 SDRAM)',
    spiFlashModel: 'Winbond 25Q32JVSIQ (32 Mbit)',
    hub75Headers: V60_HUB75_HEADERS,
    j19Pins: buildJ19Pins('T6', 'M13'),
    j20Pins: J20_LEGACY,
    jtagPins: JTAG_HEADER_PINS,
    notes:
      'V8.2 production PCB keeping the V6.0/V8.0 HUB75 J1–J16 matrix, 25 MHz crystal P6, DATA_LED- T6, and KEY1 M13 across top (J8–J1) and bottom (J9–J16) edges.',
  },
};

export function getDefaultPinsForRevision(rev: BoardRevision): PinAssignment[] {
  const board = COLORLIGHT_BOARDS[rev];
  const j1 = board.hub75Headers[0];
  const j9 = board.hub75Headers[8] || j1;
  const j11 = board.hub75Headers[10] || j1;
  return [
    {
      id: 'pin_clk_25m',
      signalName: 'clk_25m',
      physicalPin: board.oscPin,
      ioStandard: 'LVCMOS33',
      direction: 'INPUT',
      pullMode: 'NONE',
      bufferType: 'Direct (25MHz Y1 OSC)',
      connector: 'Y1 OSC',
      locked: true,
    },
    {
      id: 'pin_rst_n',
      signalName: 'rst_n',
      physicalPin: board.key1Pin,
      ioStandard: 'LVCMOS33',
      direction: 'INPUT',
      pullMode: 'UP',
      bufferType: 'Direct (J28 KEY+ Button)',
      connector: 'J28 KEY1',
    },
    {
      id: 'pin_led_status',
      signalName: 'led_status',
      physicalPin: board.led1Pin,
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: 'Direct (DATA_LED-)',
      connector: 'LED1',
    },
    {
      id: 'pin_uart_rx',
      signalName: 'uart_rx',
      physicalPin: j9.pins.r0,
      ioStandard: 'LVCMOS33',
      direction: 'INPUT',
      pullMode: 'UP',
      bufferType: 'Modded / Aux IO',
      connector: 'HUB75 J9',
    },
    {
      id: 'pin_uart_tx',
      signalName: 'uart_tx',
      physicalPin: j11.pins.b1,
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: 'Buffered (74HC245)',
      connector: 'HUB75 J11',
    },
    {
      id: 'pin_hub75_r0',
      signalName: 'hub75_r0',
      physicalPin: j1.pins.r0,
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: 'Buffered (74HC245)',
      connector: 'HUB75 J1',
      isHub75: true,
    },
    {
      id: 'pin_hub75_g0',
      signalName: 'hub75_g0',
      physicalPin: j1.pins.g0,
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: 'Buffered (74HC245)',
      connector: 'HUB75 J1',
      isHub75: true,
    },
    {
      id: 'pin_hub75_b0',
      signalName: 'hub75_b0',
      physicalPin: j1.pins.b0,
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: 'Buffered (74HC245)',
      connector: 'HUB75 J1',
      isHub75: true,
    },
    {
      id: 'pin_hub75_r1',
      signalName: 'hub75_r1',
      physicalPin: j1.pins.r1,
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: 'Buffered (74HC245)',
      connector: 'HUB75 J1',
      isHub75: true,
    },
    {
      id: 'pin_hub75_g1',
      signalName: 'hub75_g1',
      physicalPin: j1.pins.g1,
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: 'Buffered (74HC245)',
      connector: 'HUB75 J1',
      isHub75: true,
    },
    {
      id: 'pin_hub75_b1',
      signalName: 'hub75_b1',
      physicalPin: j1.pins.b1,
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: 'Buffered (74HC245)',
      connector: 'HUB75 J1',
      isHub75: true,
    },
    {
      id: 'pin_hub75_a',
      signalName: 'hub75_a',
      physicalPin: j1.pins.a,
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: 'Buffered (74HC245)',
      connector: 'HUB75 J1',
      isHub75: true,
    },
    {
      id: 'pin_hub75_clk',
      signalName: 'hub75_clk',
      physicalPin: j1.pins.clk,
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: 'Buffered (74HC245)',
      connector: 'HUB75 J1',
      isHub75: true,
    },
    {
      id: 'pin_hub75_lat',
      signalName: 'hub75_lat',
      physicalPin: j1.pins.lat,
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: 'Buffered (74HC245)',
      connector: 'HUB75 J1',
      isHub75: true,
    },
    {
      id: 'pin_hub75_oe',
      signalName: 'hub75_oe',
      physicalPin: j1.pins.oe,
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: 'Buffered (74HC245)',
      connector: 'HUB75 J1',
      isHub75: true,
    },
  ];
}
