export type NavView =
  | 'projects'
  | 'canvas'
  | 'pin-planner'
  | 'pll-wizard'
  | 'ip-library'
  | 'icestudio-importer'
  | 'timing-logs';

export type BoardRevision = 'v6.0' | 'v7.1' | 'v8.0' | 'v8.2';

export type BlockCategory =
  | 'board-io'
  | 'clock-system'
  | 'memory'
  | 'dsp'
  | 'processor-bus'
  | 'networking'
  | 'display-io'
  | 'debug';

export type BlockColorTheme = 'brown' | 'orange' | 'gold' | 'teal';

export type PortDirection = 'input' | 'output' | 'inout';

export type PortSignalType =
  | 'clock'
  | 'reset'
  | 'bit'
  | 'bus'
  | 'wishbone'
  | 'axi'
  | 'hub75'
  | 'tmds'
  | 'rmii';

export interface IpPort {
  id: string;
  name: string;
  direction: PortDirection;
  width: number; // 1 for single bit, >1 for bus [width-1:0]
  type: PortSignalType;
  pinHint?: string;
  description?: string;
}

export interface IpParameter {
  name: string;
  type: 'number' | 'string' | 'boolean' | 'memfile';
  defaultValue: string | number | boolean;
  description: string;
  options?: string[];
  optionLabels?: Record<string, string>;
}

export interface ResourceFootprint {
  luts: number;
  ebrs: number;
  plls: number;
  dsps: number;
}

export type IpBlockCollection =
  | 'ecp5-core'
  | 'basic'
  | 'collection-default'
  | 'iceGates'
  | 'iceMux'
  | 'iceFF'
  | 'iceCounter'
  | 'iceSerial'
  | 'Collection-Jedi';

export interface IpBlockDefinition {
  id: string;
  name: string;
  title: string;
  subtitle: string;
  category: BlockCategory;
  collection?: IpBlockCollection;
  colorTheme: BlockColorTheme;
  symbolKey: string;
  description: string;
  ports: IpPort[];
  parameters: IpParameter[];
  resources: ResourceFootprint;
  verilogModule: string;
  outputOnlyBuffer?: boolean; // True for HUB75 74HC245 buffered headers
  isCustom?: boolean;
}

export interface CanvasNode {
  id: string;
  blockId: string;
  instanceName: string;
  titleOverride?: string;
  subtitleOverride?: string;
  colorThemeOverride?: BlockColorTheme;
  symbolKeyOverride?: string;
  portsOverride?: IpPort[];
  x: number;
  y: number;
  width?: number;
  height?: number;
  parameterValues: Record<string, string | number | boolean>;
  memInitData?: string;
  customVerilog?: string;
}

export interface CanvasWire {
  id: string;
  sourceNodeId: string;
  sourcePortId: string;
  targetNodeId: string;
  targetPortId: string;
}

export type IoStandard = 'LVCMOS33' | 'LVCMOS25' | 'LVCMOS18' | 'LVDS' | 'SSTL135_I';
export type PullMode = 'NONE' | 'UP' | 'DOWN' | 'KEEPER';

export interface PinAssignment {
  id: string;
  signalName: string;
  physicalPin: string;
  ioStandard: IoStandard;
  direction: 'INPUT' | 'OUTPUT' | 'INOUT';
  pullMode: PullMode;
  bufferType: string;
  connector?: string;
  isHub75?: boolean;
  locked?: boolean;
}

export interface PllOutputConfig {
  id: 'CLKOP' | 'CLKOS' | 'CLKOS2' | 'CLKOS3';
  label: string;
  enabled: boolean;
  targetFreqMhz: number;
  phaseDeg: number;
}

export interface PllConfig {
  clkinFreqMhz: number;
  clkinPin: string;
  feedbackMode: 'CLKOP' | 'INTERNAL';
  outputs: PllOutputConfig[];
}

export interface TimingPath {
  source: string;
  destination: string;
  type: 'Net (Route)' | 'Cell (Logic)' | 'RAM Access' | 'I/O Output' | 'PLL Lock';
  delayNs: number;
  slackNs: number;
}

export interface RtlDiagnostic {
  severity: 'error' | 'warning' | 'info';
  source: string;
  message: string;
}

export interface DiagnosticHint {
  code: string;
  severity: 'error' | 'warning' | 'info';
  title: string;
  detail: string;
}

export interface ToolchainDoctorReport {
  available: boolean;
  ossCadSuiteRoot: string | null;
  foundLocalSuite: boolean;
  resolvedPaths: {
    yosys?: string | null;
    nextpnr?: string | null;
    ecppack?: string | null;
    openFPGALoader?: string | null;
  };
  versions: {
    yosys?: string;
    nextpnr?: string;
    ecppack?: string;
    openFPGALoader?: string;
  };
  boardsSupport: {
    colorlight5a75e: boolean;
    colorlight: boolean;
    fallbackMode: boolean;
  };
  scanUsbLines: string[];
  ftdiMode: 'libusbK-ready' | 'usb-detected' | 'not-detected' | 'unavailable';
  hints: DiagnosticHint[];
}

export interface JtagDetectResult {
  success: boolean;
  status:
    | 'detected_ecp5'
    | 'wrong_idcode'
    | 'tdo_stuck_0'
    | 'device_busy'
    | 'driver_mismatch'
    | 'not_detected'
    | 'toolchain_missing';
  idcodes: string[];
  expectedIdcode: string;
  deviceCount: number;
  command: string;
  logs: string[];
  hints: DiagnosticHint[];
}

export type PipelineStageId = 'synthesis' | 'pnr' | 'bitstream' | 'flash';
export type PipelineStageStatus = 'idle' | 'running' | 'preflight' | 'success' | 'error';
export type CanvasDockTab = 'catalog' | PipelineStageId;

export interface BuildReport {
  status: 'idle' | 'running' | 'success' | 'error';
  runner?: 'preflight' | 'local-bridge' | 'host-toolchain';
  lastRunAt?: string;
  stageStates?: Partial<Record<PipelineStageId, PipelineStageStatus>>;
  targetFreqMhz: number;
  achievedFreqMhz: number;
  lutsUsed: number;
  lutsTotal: number;
  ebrUsed: number;
  ebrTotal: number;
  pllUsed: number;
  pllTotal: number;
  wnsNs: number;
  tnsNs: number;
  bitstreamBytes: number;
  criticalPaths: TimingPath[];
  diagnostics?: RtlDiagnostic[];
  hardwareHints?: DiagnosticHint[];
  logs: {
    yosys: string[];
    nextpnr: string[];
    ecppack: string[];
    openFPGALoader: string[];
  };
}

export interface BuildJobRecord {
  id: string;
  projectId: string;
  action: 'preflight' | 'verify' | 'synthesis' | 'pnr' | 'bitstream' | 'flash';
  runner: 'preflight' | 'local-bridge' | 'host-toolchain';
  status: 'running' | 'success' | 'error';
  targetFreqMhz: number;
  achievedFreqMhz: number | null;
  lutsUsed: number | null;
  ebrUsed: number | null;
  pllUsed: number | null;
  wnsNs: number | null;
  tnsNs: number | null;
  bitstreamBytes: number | null;
  logs: BuildReport['logs'];
  createdAt: string;
}

export interface FpgaProject {
  id: string;
  name: string;
  filename: string;
  description: string;
  boardRevision: BoardRevision;
  hub75BufferBypassed: boolean;
  accentTheme: BlockColorTheme;
  iconKey: string;
  nodes: CanvasNode[];
  wires: CanvasWire[];
  pins: PinAssignment[];
  pllConfig: PllConfig;
  buildReport: BuildReport;
  updatedAt: string;
  importedFromIce?: boolean;
}

export interface BridgeState {
  connected: boolean;
  connecting: boolean;
  url: string;
  hostToolchainAvailable?: boolean;
  toolchainVersions?: {
    yosys?: string;
    nextpnr?: string;
    ecppack?: string;
    openFPGALoader?: string;
  };
  doctor?: ToolchainDoctorReport;
  lastError?: string;
}

export interface FlashOptions {
  mode: 'sram' | 'flash';
  cable: string;
  freqHz?: number;
  pins?: string;
  cableIndex?: number | null;
  icestudioCompat?: boolean;
}

export interface IceBlock {
  id: string;
  type: string;
  position: { x: number; y: number };
  size?: { width: number; height: number };
  data?: {
    name?: string;
    code?: string;
    info?: string;
    value?: string | number;
    list?: string;
    format?: number;
    size?: number;
    range?: string;
    blockColor?: string;
    readonly?: boolean;
    virtual?: boolean;
    pins?: Array<{ index?: string; name?: string; value?: string }>;
    ports?: {
      in?: Array<{ name: string; size?: number; range?: string }>;
      out?: Array<{ name: string; size?: number; range?: string }>;
    };
    params?: Array<{ name: string; value?: string }>;
    clock?: boolean;
    local?: boolean;
  };
}

export interface IceWire {
  source: { block: string; port: string };
  target: { block: string; port: string };
  size?: number;
  vertices?: Array<{ x: number; y: number }>;
}

export interface IceProjectJson {
  version: string;
  package?: {
    name?: string;
    version?: string;
    description?: string;
    author?: string;
    image?: string;
  };
  design: {
    board: string;
    graph: {
      blocks: IceBlock[];
      wires: IceWire[];
    };
  };
  dependencies?: Record<string, IceProjectJson>;
  ecp5_extensions?: {
    boardRevision?: BoardRevision;
    pins?: PinAssignment[];
    pllConfig?: PllConfig;
  };
}
