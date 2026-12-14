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
  hub75Headers: Hub75Header[];
  j19Pins: GpioHeaderPin[];
  j20Pins: GpioHeaderPin[];
  notes: string;
}

const COMMON_HUB75_HEADERS: Hub75Header[] = [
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

const J19_BASE: GpioHeaderPin[] = [
  { label: 'P11', pin: 'P11', role: 'io', note: 'J19 Pin 1 · Direct GPIO / UART RX' },
  { label: 'R7', pin: 'R7', role: 'io', note: 'J19 Pin 2 · KEY1 / Direct Input' },
  { label: 'G3', pin: 'G3', role: 'io', note: 'J19 Pin 3 · General Purpose I/O' },
  { label: 'H4', pin: 'H4', role: 'io', note: 'J19 Pin 4 · General Purpose I/O' },
  { label: 'GND', pin: 'GND', role: 'gnd', note: 'Ground Reference' },
];

const J20_BASE: GpioHeaderPin[] = [
  { label: 'P12', pin: 'P12', role: 'io', note: 'J20 Pin 1 · Direct GPIO / UART TX' },
  { label: 'T6', pin: 'T6', role: 'io', note: 'J20 Pin 2 · Onboard LED1 (Active Low)' },
  { label: 'K4', pin: 'K4', role: 'io', note: 'J20 Pin 3 · General Purpose I/O' },
  { label: 'K5', pin: 'K5', role: 'io', note: 'J20 Pin 4 · General Purpose I/O' },
  { label: '3V3', pin: '3V3', role: 'vcc', note: '3.3V Regulated Rail' },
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
    phyModel: 'Broadcom B50612D Dual GbE PHY',
    hub75Headers: COMMON_HUB75_HEADERS,
    j19Pins: J19_BASE,
    j20Pins: J20_BASE,
    notes:
      'All 16 HUB75 ports (J1–J16) route through unidirectional 74HC245 3.3V→5V level-shifting buffers (FPGA→HUB75 output-only unless U27–U42 are physically removed/bridged). Shared scan control (A/B/C/D/E/CLK/LAT/OE) fans out across headers.',
  },
  'v7.1': {
    revision: 'v7.1',
    label: 'Colorlight 5A-75E v7.1',
    fpgaPart: 'LFE5U-25F-6BG256C',
    package: 'CABGA256',
    speedGrade: '6',
    oscPin: 'P6',
    oscFreqMhz: 25,
    led1Pin: 'T6',
    key1Pin: 'M13',
    phyModel: 'Realtek RTL8211FD Dual GbE PHY (v7.1)',
    hub75Headers: COMMON_HUB75_HEADERS,
    j19Pins: J19_BASE,
    j20Pins: J20_BASE,
    notes:
      'v7.1 transitions to dual Realtek RTL8211FD Gigabit PHYs and moves KEY1 to M13. HUB75 J1–J16 remain buffered by 74HC245 transceivers locked to output direction.',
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
    phyModel: 'Realtek RTL8211FD Dual GbE PHY (v8.0)',
    hub75Headers: COMMON_HUB75_HEADERS,
    j19Pins: J19_BASE,
    j20Pins: J20_BASE,
    notes:
      'v8.0 production PCB with 25 MHz crystal at P6, LED1 at T6, KEY1 at R7, and 16 buffered HUB75 connectors (J8–J1 top edge, J9–J16 bottom edge).',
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
    phyModel: 'Realtek RTL8211FD Dual GbE PHY (v8.2)',
    hub75Headers: COMMON_HUB75_HEADERS,
    j19Pins: J19_BASE,
    j20Pins: J20_BASE,
    notes:
      'Latest Colorlight 5A-75E v8.2 revision with 25 MHz crystal at P6, LED1 at T6, KEY1 at M13, Winbond W25Q32 SPI Flash, and 16 buffered 74HC245 HUB75 headers (J1–J16).',
  },
};

export function getDefaultPinsForRevision(rev: BoardRevision): PinAssignment[] {
  const board = COLORLIGHT_BOARDS[rev];
  const j1 = board.hub75Headers[0];
  return [
    {
      id: 'pin_clk_25m',
      signalName: 'clk_25m',
      physicalPin: board.oscPin,
      ioStandard: 'LVCMOS33',
      direction: 'INPUT',
      pullMode: 'NONE',
      bufferType: 'Direct (25MHz OSC)',
      connector: 'OSC',
      locked: true,
    },
    {
      id: 'pin_rst_n',
      signalName: 'rst_n',
      physicalPin: board.key1Pin,
      ioStandard: 'LVCMOS33',
      direction: 'INPUT',
      pullMode: 'UP',
      bufferType: 'Direct (KEY1 Button)',
      connector: 'KEY1',
    },
    {
      id: 'pin_led_status',
      signalName: 'led_status',
      physicalPin: board.led1Pin,
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: 'Direct (Onboard LED1)',
      connector: 'LED1',
    },
    {
      id: 'pin_uart_rx',
      signalName: 'uart_rx',
      physicalPin: 'P11',
      ioStandard: 'LVCMOS33',
      direction: 'INPUT',
      pullMode: 'UP',
      bufferType: 'Direct (J19 Header)',
      connector: 'J19',
    },
    {
      id: 'pin_uart_tx',
      signalName: 'uart_tx',
      physicalPin: 'P12',
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: 'Direct (J20 Header)',
      connector: 'J20',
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
