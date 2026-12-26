import { COLORLIGHT_BOARDS } from '../data/boards';
import {
  BoardRevision,
  CanvasNode,
  FpgaProject,
  IpPort,
  PinAssignment,
} from '../types/fpga';

export interface BoardPinMeta {
  connector: string;
  bufferType: string;
  isHub75: boolean;
  hubLabel?: string;
}

export const BOARD_PIN_BLOCK_IDS = new Set([
  'ice_input_pin',
  'ice_output_pin',
  'board_colorlight_5a75e',
  'j19_inputs',
  'j20_outputs',
  'hub75_j1_output',
]);

export function normalizePinSite(pin: string): string {
  return String(pin || '').trim().toUpperCase();
}

export function describeBoardPin(
  revision: BoardRevision,
  physicalPin: string,
  direction?: PinAssignment['direction']
): BoardPinMeta {
  const board = COLORLIGHT_BOARDS[revision];
  const site = normalizePinSite(physicalPin);

  if (site && site === normalizePinSite(board.oscPin)) {
    return {
      connector: 'Y1 OSC',
      bufferType: `Direct (${board.oscFreqMhz}MHz Y1 OSC)`,
      isHub75: false,
    };
  }
  if (site && site === normalizePinSite(board.led1Pin)) {
    return {
      connector: 'LED1',
      bufferType: 'Direct (DATA_LED-)',
      isHub75: false,
    };
  }
  if (site && site === normalizePinSite(board.key1Pin)) {
    return {
      connector: 'J28 KEY1',
      bufferType: 'Direct (J28 KEY+ Button)',
      isHub75: false,
    };
  }

  for (const header of board.hub75Headers) {
    for (const [key, val] of Object.entries(header.pins)) {
      if (normalizePinSite(val) === site) {
        return {
          connector: `HUB75 ${header.id}`,
          bufferType: direction === 'INPUT' ? 'Modded / Aux IO' : 'Buffered (74HC245)',
          isHub75: true,
          hubLabel: key.toUpperCase(),
        };
      }
    }
  }

  return {
    connector: 'GPIO',
    bufferType:
      direction === 'INPUT'
        ? 'Direct (Input)'
        : direction === 'INOUT'
        ? 'Direct (Inout)'
        : 'Direct (Output)',
    isHub75: false,
  };
}

export interface GroupedPinChoice {
  pin: string;
  label: string;
  compactLabel: string;
  location: string;
  isOnboard: boolean;
  isSharedHub75?: boolean;
}

export interface PinChoiceGroup {
  groupLabel: string;
  options: GroupedPinChoice[];
}

const HUB75_PIN_META: Record<string, { idcPin: number; label: string; shared?: boolean }> = {
  r0: { idcPin: 1, label: 'R0' },
  g0: { idcPin: 2, label: 'G0' },
  b0: { idcPin: 3, label: 'B0' },
  r1: { idcPin: 5, label: 'R1' },
  g1: { idcPin: 6, label: 'G1' },
  b1: { idcPin: 7, label: 'B1' },
  e: { idcPin: 8, label: 'E', shared: true },
  a: { idcPin: 9, label: 'A', shared: true },
  b: { idcPin: 10, label: 'B', shared: true },
  c: { idcPin: 11, label: 'C', shared: true },
  d: { idcPin: 12, label: 'D', shared: true },
  clk: { idcPin: 13, label: 'CLK', shared: true },
  lat: { idcPin: 14, label: 'STB', shared: true },
  oe: { idcPin: 15, label: 'OE', shared: true },
};

export function getGroupedBoardPinChoices(revision: BoardRevision): PinChoiceGroup[] {
  const board = COLORLIGHT_BOARDS[revision];
  const seen = new Set<string>();
  const groups: PinChoiceGroup[] = [];

  const register = (choice: GroupedPinChoice): GroupedPinChoice | null => {
    const p = normalizePinSite(choice.pin);
    if (!p || p === 'GND' || p === '3V3' || p === 'PWR' || seen.has(p)) return null;
    seen.add(p);
    return { ...choice, pin: p };
  };

  const onboardOptions: GroupedPinChoice[] = [
    register({
      pin: board.key1Pin,
      label: `${board.key1Pin} — Onboard Button (J28 KEY+)`,
      compactLabel: `${board.key1Pin} · Onboard KEY+`,
      location: 'Onboard Button (J28 KEY+)',
      isOnboard: true,
    }),
    register({
      pin: board.led1Pin,
      label: `${board.led1Pin} — Onboard LED1 (DATA_LED-)`,
      compactLabel: `${board.led1Pin} · Onboard LED1`,
      location: 'Onboard LED1 (DATA_LED-)',
      isOnboard: true,
    }),
    register({
      pin: board.oscPin,
      label: `${board.oscPin} — Onboard Clock ${board.oscFreqMhz} MHz (Y1 OSC)`,
      compactLabel: `${board.oscPin} · Y1 ${board.oscFreqMhz}MHz OSC`,
      location: `Onboard Clock ${board.oscFreqMhz} MHz (Y1 OSC)`,
      isOnboard: true,
    }),
  ].filter((x): x is GroupedPinChoice => x !== null);

  if (onboardOptions.length > 0) {
    groups.push({
      groupLabel: `Onboard (${board.label})`,
      options: onboardOptions,
    });
  }

  for (const h of board.hub75Headers) {
    const opts: GroupedPinChoice[] = [];
    const orderedKeys = ['r0', 'g0', 'b0', 'r1', 'g1', 'b1', 'a', 'b', 'c', 'd', 'e', 'clk', 'lat', 'oe'] as const;
    for (const k of orderedKeys) {
      const val = h.pins[k];
      const info = HUB75_PIN_META[k] || { idcPin: 0, label: k.toUpperCase() };
      const sharedSuffix = info.shared ? ' · shared J1–J16' : '';
      const location = `HUB75 ${h.id} · Pin ${info.idcPin} (${info.label}${sharedSuffix})`;
      const item = register({
        pin: val,
        label: `${val} — ${h.id} · Pin ${info.idcPin} (${info.label}${sharedSuffix})`,
        compactLabel: `${val} · ${h.id}.${info.label} (P${info.idcPin})`,
        location,
        isOnboard: false,
        isSharedHub75: info.shared,
      });
      if (item) opts.push(item);
    }
    if (opts.length > 0) {
      groups.push({
        groupLabel: `HUB75 ${h.id} (74HC245 Output Header)`,
        options: opts,
      });
    }
  }

  return groups;
}

export function describePinLocation(revision: BoardRevision, physicalPin: string): string {
  const site = normalizePinSite(physicalPin);
  if (!site) return 'Unassigned';
  for (const g of getGroupedBoardPinChoices(revision)) {
    const found = g.options.find((o) => o.pin === site);
    if (found) return found.location;
  }
  return `Custom FPGA Ball (${site})`;
}

export function getAllBoardPinChoices(revision: BoardRevision): Array<{ pin: string; label: string }> {
  return getGroupedBoardPinChoices(revision).flatMap((g) =>
    g.options.map((o) => ({ pin: o.pin, label: o.location }))
  );
}

export function findPinForSignalNames(
  pins: PinAssignment[],
  preferredNames: string[],
  direction?: PinAssignment['direction']
): PinAssignment | undefined {
  for (const name of preferredNames) {
    const lower = name.toLowerCase();
    const match = pins.find(
      (p) =>
        p.signalName.toLowerCase() === lower &&
        (!direction || p.direction === direction || p.direction === 'INOUT')
    );
    if (match) return match;
  }
  return undefined;
}

function getNodeSignalList(node: CanvasNode): string[] {
  const raw = String(
    node.parameterValues?.SIGNALS ||
      node.parameterValues?.SIGNAL ||
      node.instanceName ||
      ''
  );
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function findPrimaryPinForNode(
  pins: PinAssignment[],
  node: CanvasNode
): PinAssignment | undefined {
  if (node.blockId !== 'ice_input_pin' && node.blockId !== 'ice_output_pin') {
    return undefined;
  }

  // 1. Deterministic ID link created by iceParser / pinSync
  if (node.id === 'ice-sys-clk') {
    const sysPin = pins.find((p) => p.id === 'pin_sysclk');
    if (sysPin) return sysPin;
  }
  const byNodeId = pins.find((p) => p.id === `pin_${node.id}_0` || p.id === `pin_${node.id}`);
  if (byNodeId) return byNodeId;

  // 2. Signal name match (case-insensitive)
  const expectedDir = node.blockId === 'ice_input_pin' ? 'INPUT' : 'OUTPUT';
  const sigs = getNodeSignalList(node);
  const bySig = findPinForSignalNames(pins, sigs, expectedDir);
  if (bySig) return bySig;

  // 3. Fallback without direction filter in case user flipped INOUT/INPUT/OUTPUT
  return findPinForSignalNames(pins, [...sigs, node.instanceName]);
}

export function formatIoNodeTitle(
  node: CanvasNode,
  signalName: string,
  physicalPin: string,
  prevSignalName?: string
): string {
  const pinTag = normalizePinSite(physicalPin);
  const isClk = node.blockId === 'ice_input_pin' && Boolean(node.parameterValues?.CLOCK);
  const defaultPrefix = node.blockId === 'ice_output_pin' ? 'OUT' : isClk ? 'CLK' : 'IN';

  const curTitle = (node.titleOverride || '').trim();
  const match = curTitle.match(/^(CLK|IN|OUT):\s*(.+?)\s*\[[^\]]*\]$/i);
  if (match) {
    const prefix = match[1].toUpperCase();
    let display = match[2].trim();
    if (
      prevSignalName &&
      display.toLowerCase() === prevSignalName.toLowerCase() &&
      signalName
    ) {
      display = signalName;
    }
    return `${prefix}: ${display}${pinTag ? ` [${pinTag}]` : ''}`;
  }

  const label = signalName || node.instanceName || (node.blockId === 'ice_output_pin' ? 'out' : 'in');
  return `${defaultPrefix}: ${label}${pinTag ? ` [${pinTag}]` : ''}`;
}

export function isClockSignalOrNode(node: CanvasNode, signalName?: string): boolean {
  if (node.id === 'ice-sys-clk') return true;
  if (node.blockId === 'ice_input_pin' && Boolean(node.parameterValues?.CLOCK)) return true;
  const sig = (signalName || String(node.parameterValues?.SIGNAL || node.instanceName || '')).toLowerCase();
  return sig === 'clk_25m' || sig === 'clk' || sig === 'osc_clk';
}

/**
 * Reconciles every PinAssignment's board metadata (connector / bufferType / isHub75)
 * and projects live Pin Planner state onto all matching Canvas I/O nodes.
 */
export function syncCanvasNodesFromPins(project: FpgaProject): FpgaProject {
  const syncedPins = project.pins.map((pin) => {
    const meta = describeBoardPin(project.boardRevision, pin.physicalPin, pin.direction);
    if (
      pin.connector === meta.connector &&
      pin.bufferType === meta.bufferType &&
      Boolean(pin.isHub75) === meta.isHub75
    ) {
      return pin;
    }
    return {
      ...pin,
      connector: meta.connector,
      bufferType: meta.bufferType,
      isHub75: meta.isHub75,
    };
  });

  const nodes = project.nodes.map((node) => {
    if (node.blockId !== 'ice_input_pin' && node.blockId !== 'ice_output_pin') {
      return node;
    }
    const primaryPin = findPrimaryPinForNode(syncedPins, node);
    if (!primaryPin) return node;

    const sigs = getNodeSignalList(node);
    const prevPrimarySig = String(node.parameterValues?.SIGNAL || sigs[0] || node.instanceName || '');
    const nextSigs = sigs.length > 0 ? [...sigs] : [primaryPin.signalName];
    nextSigs[0] = primaryPin.signalName;
    const nextSigJoined = nextSigs.join(',');
    const nextPinSite = normalizePinSite(primaryPin.physicalPin);
    const nextTitle = formatIoNodeTitle(node, primaryPin.signalName, nextPinSite, prevPrimarySig);
    const nextInstance =
      node.instanceName === prevPrimarySig ? primaryPin.signalName : node.instanceName;

    if (
      node.parameterValues?.PIN === nextPinSite &&
      node.parameterValues?.SIGNAL === primaryPin.signalName &&
      node.parameterValues?.SIGNALS === nextSigJoined &&
      node.titleOverride === nextTitle &&
      node.instanceName === nextInstance
    ) {
      return node;
    }

    return {
      ...node,
      instanceName: nextInstance,
      titleOverride: nextTitle,
      parameterValues: {
        ...node.parameterValues,
        SIGNAL: primaryPin.signalName,
        SIGNALS: nextSigJoined,
        PIN: nextPinSite,
      },
    };
  });

  const clkPin =
    findPinForSignalNames(syncedPins, ['clk_25m', 'clk', 'osc_clk'], 'INPUT') ||
    syncedPins.find((p) => p.id === 'pin_sysclk');
  const nextClkinPin = clkPin ? normalizePinSite(clkPin.physicalPin) : project.pllConfig.clkinPin;

  const pinsChanged = syncedPins.some((p, i) => p !== project.pins[i]);
  const nodesChanged = nodes.some((n, i) => n !== project.nodes[i]);
  const pllChanged = nextClkinPin !== project.pllConfig.clkinPin;

  if (!pinsChanged && !nodesChanged && !pllChanged) return project;

  return {
    ...project,
    pins: syncedPins,
    nodes,
    pllConfig: pllChanged
      ? { ...project.pllConfig, clkinPin: nextClkinPin }
      : project.pllConfig,
  };
}

/**
 * Updates a pin in Board Pin Planner and immediately propagates signal renames,
 * physical ball changes, board metadata (74HC245 buffer vs LED1 direct), and PLL
 * reference pin updates to every linked Canvas block.
 */
export function updatePinAssignmentSynced(
  project: FpgaProject,
  pinId: string,
  field: keyof PinAssignment,
  rawValue: string
): FpgaProject {
  const targetPin = project.pins.find((p) => p.id === pinId);
  if (!targetPin) return project;

  const oldSignal = targetPin.signalName;
  const value = field === 'physicalPin' ? normalizePinSite(rawValue) : rawValue;

  // Enforce 74HC245 output-only direction if not bypassed
  if (field === 'direction' && targetPin.isHub75 && !project.hub75BufferBypassed && value !== 'OUTPUT') {
    return project;
  }

  const nextPins = project.pins.map((pin) => {
    if (pin.id !== pinId) return pin;
    const updated: PinAssignment = { ...pin, [field]: value };
    if (field === 'physicalPin' || field === 'direction') {
      const meta = describeBoardPin(project.boardRevision, updated.physicalPin, updated.direction);
      updated.connector = meta.connector;
      updated.bufferType = meta.bufferType;
      updated.isHub75 = meta.isHub75;
    }
    return updated;
  });

  const updatedPin = nextPins.find((p) => p.id === pinId)!;

  // Sync matching Canvas ice_input_pin / ice_output_pin blocks (match old signal/ID before rename)
  const nextNodes = project.nodes.map((node) => {
    if (node.blockId !== 'ice_input_pin' && node.blockId !== 'ice_output_pin') {
      return node;
    }
    const sigs = getNodeSignalList(node);
    const idMatch =
      (node.id === 'ice-sys-clk' && pinId === 'pin_sysclk') ||
      pinId === `pin_${node.id}_0` ||
      pinId === `pin_${node.id}`;
    const sigIdx = sigs.findIndex((s) => s.toLowerCase() === oldSignal.toLowerCase());
    if (!idMatch && sigIdx === -1) return node;

    const nextSigs = sigs.length > 0 ? [...sigs] : [updatedPin.signalName];
    if (field === 'signalName') {
      const idx = sigIdx >= 0 ? sigIdx : 0;
      nextSigs[idx] = updatedPin.signalName;
    }
    const isPrimary = idMatch || sigIdx <= 0;
    const nextPinSite = isPrimary
      ? normalizePinSite(updatedPin.physicalPin)
      : normalizePinSite(String(node.parameterValues?.PIN || updatedPin.physicalPin));
    const nextPrimarySig = nextSigs[0] || updatedPin.signalName;
    const nextInstance =
      field === 'signalName' && isPrimary && node.instanceName.toLowerCase() === oldSignal.toLowerCase()
        ? updatedPin.signalName
        : node.instanceName;
    const nextTitle = formatIoNodeTitle(
      node,
      nextPrimarySig,
      nextPinSite,
      field === 'signalName' && isPrimary ? oldSignal : undefined
    );

    return {
      ...node,
      instanceName: nextInstance,
      titleOverride: nextTitle,
      parameterValues: {
        ...node.parameterValues,
        SIGNAL: nextPrimarySig,
        SIGNALS: nextSigs.join(','),
        PIN: nextPinSite,
      },
    };
  });

  const isClkPin =
    pinId === 'pin_sysclk' ||
    pinId === 'pin_clk_25m' ||
    oldSignal.toLowerCase() === 'clk_25m' ||
    updatedPin.signalName.toLowerCase() === 'clk_25m';

  return {
    ...project,
    pins: nextPins,
    nodes: nextNodes,
    pllConfig: isClkPin && field === 'physicalPin'
      ? { ...project.pllConfig, clkinPin: normalizePinSite(updatedPin.physicalPin) }
      : project.pllConfig,
  };
}

/**
 * Updates an ice_input_pin / ice_output_pin node from the Canvas Inspector and
 * immediately syncs the change to Board Pin Planner (project.pins) and PLL config.
 */
export function updateNodePinSynced(
  project: FpgaProject,
  nodeId: string,
  patch: { instanceName?: string; signal?: string; pin?: string }
): FpgaProject {
  const node = project.nodes.find((n) => n.id === nodeId);
  if (!node || (node.blockId !== 'ice_input_pin' && node.blockId !== 'ice_output_pin')) {
    return project;
  }

  const expectedDir: PinAssignment['direction'] =
    node.blockId === 'ice_input_pin' ? 'INPUT' : 'OUTPUT';
  const oldSigs = getNodeSignalList(node);
  const oldSignal = String(node.parameterValues?.SIGNAL || oldSigs[0] || node.instanceName || '');
  const oldPin = normalizePinSite(String(node.parameterValues?.PIN || ''));

  const nextSignal =
    patch.signal !== undefined ? patch.signal : oldSignal;
  const nextPin =
    patch.pin !== undefined ? normalizePinSite(patch.pin) : oldPin;
  const nextInstance =
    patch.instanceName !== undefined ? patch.instanceName : node.instanceName;

  const nextSigs = oldSigs.length > 0 ? [...oldSigs] : [nextSignal];
  nextSigs[0] = nextSignal;
  const nextTitle = formatIoNodeTitle(node, nextSignal, nextPin, oldSignal);

  const nextNodes = project.nodes.map((n) =>
    n.id === nodeId
      ? {
          ...n,
          instanceName: nextInstance,
          titleOverride: nextTitle,
          parameterValues: {
            ...n.parameterValues,
            SIGNAL: nextSignal,
            SIGNALS: nextSigs.join(','),
            PIN: nextPin,
          },
        }
      : n
  );

  // Locate matching pin row in project.pins
  const matchedPin = findPrimaryPinForNode(project.pins, node);
  let nextPins: PinAssignment[];
  if (matchedPin) {
    nextPins = project.pins.map((p) => {
      if (p.id !== matchedPin.id) return p;
      const effectivePin = nextPin || p.physicalPin;
      const meta = describeBoardPin(project.boardRevision, effectivePin, p.direction);
      return {
        ...p,
        signalName: nextSignal || p.signalName,
        physicalPin: effectivePin,
        connector: meta.connector,
        bufferType: meta.bufferType,
        isHub75: meta.isHub75,
      };
    });
  } else {
    const board = COLORLIGHT_BOARDS[project.boardRevision];
    const fallbackPin =
      nextPin ||
      (node.blockId === 'ice_input_pin' ? board.key1Pin : board.led1Pin);
    const meta = describeBoardPin(project.boardRevision, fallbackPin, expectedDir);
    const created: PinAssignment = {
      id: node.id === 'ice-sys-clk' ? 'pin_sysclk' : `pin_${node.id}_0`,
      signalName: nextSignal || (node.blockId === 'ice_input_pin' ? 'in_pin' : 'out_pin'),
      physicalPin: fallbackPin,
      ioStandard: 'LVCMOS33',
      direction: expectedDir,
      pullMode: node.blockId === 'ice_input_pin' && !isClockSignalOrNode(node, nextSignal) ? 'UP' : 'NONE',
      bufferType: meta.bufferType,
      connector: meta.connector,
      isHub75: meta.isHub75,
    };
    nextPins = [...project.pins, created];
  }

  const nextClkinPin =
    isClockSignalOrNode(node, nextSignal) && nextPin
      ? nextPin
      : project.pllConfig.clkinPin;

  return {
    ...project,
    nodes: nextNodes,
    pins: nextPins,
    pllConfig:
      nextClkinPin !== project.pllConfig.clkinPin
        ? { ...project.pllConfig, clkinPin: nextClkinPin }
        : project.pllConfig,
  };
}

/**
 * Ensures a newly added ice_input_pin / ice_output_pin block has a matching PinAssignment row.
 */
export function ensurePinForAddedNode(project: FpgaProject, node: CanvasNode): FpgaProject {
  if (node.blockId !== 'ice_input_pin' && node.blockId !== 'ice_output_pin') {
    return project;
  }
  const board = COLORLIGHT_BOARDS[project.boardRevision];
  const expectedDir: PinAssignment['direction'] =
    node.blockId === 'ice_input_pin' ? 'INPUT' : 'OUTPUT';
  const baseSig = String(node.parameterValues?.SIGNAL || node.instanceName || (expectedDir === 'INPUT' ? 'in_pin' : 'out_pin'));
  const existingSigs = new Set(project.pins.map((p) => p.signalName.toLowerCase()));
  let sigName = baseSig;
  let suffix = 1;
  while (existingSigs.has(sigName.toLowerCase())) {
    sigName = `${baseSig}_${suffix++}`;
  }
  const explicitPin = normalizePinSite(String(node.parameterValues?.PIN || ''));
  const usedPins = new Set(project.pins.map((p) => normalizePinSite(p.physicalPin)));
  const j1 = board.hub75Headers[0].pins;
  const j1OutputPool = [
    j1.r0,
    j1.g0,
    j1.b0,
    j1.r1,
    j1.g1,
    j1.b1,
    j1.a,
    j1.b,
    j1.clk,
    j1.lat,
    j1.oe,
    j1.c,
    j1.d,
    j1.e,
  ].map(normalizePinSite);
  const inputPool = [
    board.key1Pin,
    ...['P11', 'M13', 'P12', 'T3', 'R4', 'L4', 'L5'].filter(
      (p) => p !== board.key1Pin && p !== board.oscPin && p !== board.led1Pin
    ),
  ].map(normalizePinSite);

  let physPin = explicitPin;
  if (!physPin) {
    if (expectedDir === 'OUTPUT') {
      const hasExistingOutputPin = project.pins.some((p) => p.direction === 'OUTPUT');
      physPin = hasExistingOutputPin
        ? j1OutputPool.find((p) => !usedPins.has(p)) || normalizePinSite(board.led1Pin)
        : normalizePinSite(board.led1Pin);
    } else {
      physPin = inputPool.find((p) => !usedPins.has(p)) || normalizePinSite(board.key1Pin);
    }
  }
  const meta = describeBoardPin(project.boardRevision, physPin, expectedDir);
  const pinRow: PinAssignment = {
    id: `pin_${node.id}_0`,
    signalName: sigName,
    physicalPin: physPin,
    ioStandard: 'LVCMOS33',
    direction: expectedDir,
    pullMode: expectedDir === 'INPUT' ? 'UP' : 'NONE',
    bufferType: meta.bufferType,
    connector: meta.connector,
    isHub75: meta.isHub75,
  };

  const title = formatIoNodeTitle(node, sigName, physPin);
  const syncedNode: CanvasNode = {
    ...node,
    instanceName: sigName,
    titleOverride: title,
    parameterValues: {
      ...node.parameterValues,
      SIGNAL: sigName,
      SIGNALS: sigName,
      PIN: physPin,
    },
  };

  return {
    ...project,
    nodes: [...project.nodes, syncedNode],
    pins: [...project.pins, pinRow],
  };
}

/**
 * Removes orphan PinAssignment rows when an ice_input_pin / ice_output_pin block is deleted from Canvas.
 */
export function removePinsForDeletedNode(project: FpgaProject, nodeId: string): FpgaProject {
  const node = project.nodes.find((n) => n.id === nodeId);
  const nextNodes = project.nodes.filter((n) => n.id !== nodeId);
  const nextWires = project.wires.filter((w) => w.sourceNodeId !== nodeId && w.targetNodeId !== nodeId);

  if (!node || (node.blockId !== 'ice_input_pin' && node.blockId !== 'ice_output_pin')) {
    return { ...project, nodes: nextNodes, wires: nextWires };
  }

  const sigSet = new Set(getNodeSignalList(node).map((s) => s.toLowerCase()));
  const nextPins = project.pins.filter((p) => {
    if (p.locked) return true;
    if (node.id === 'ice-sys-clk' && p.id === 'pin_sysclk') return false;
    if (p.id === `pin_${node.id}` || p.id.startsWith(`pin_${node.id}_`)) return false;
    if (sigSet.has(p.signalName.toLowerCase())) {
      // Only delete if no other node references this signal
      const usedElsewhere = nextNodes.some(
        (other) =>
          (other.blockId === 'ice_input_pin' || other.blockId === 'ice_output_pin') &&
          getNodeSignalList(other).some((s) => s.toLowerCase() === p.signalName.toLowerCase())
      );
      return usedElsewhere;
    }
    return true;
  });

  return { ...project, nodes: nextNodes, wires: nextWires, pins: nextPins };
}

/**
 * Live pin bindings for board-level composite blocks (board_colorlight_5a75e, j19_inputs, j20_outputs).
 */
export interface LinkedPinBinding {
  portId: string;
  label: string;
  pin?: PinAssignment;
  preferredNames: string[];
  direction: PinAssignment['direction'];
}

export function getLinkedPinBindingsForNode(
  node: CanvasNode,
  pins: PinAssignment[]
): LinkedPinBinding[] {
  if (node.blockId === 'board_colorlight_5a75e') {
    return [
      {
        portId: 'clk_25m',
        label: '25 MHz OSC (clk_25m)',
        preferredNames: ['clk_25m', 'clk', 'osc_clk'],
        direction: 'INPUT',
        pin: findPinForSignalNames(pins, ['clk_25m', 'clk', 'osc_clk'], 'INPUT'),
      },
      {
        portId: 'rst_n',
        label: 'Reset / KEY1 (rst_n)',
        preferredNames: ['rst_n', 'key1', 'reset_n'],
        direction: 'INPUT',
        pin: findPinForSignalNames(pins, ['rst_n', 'key1', 'reset_n'], 'INPUT'),
      },
    ];
  }
  if (node.blockId === 'j19_inputs') {
    return [
      {
        portId: 'uart_rx_pin',
        label: 'UART RX',
        preferredNames: ['uart_rx', 'rx'],
        direction: 'INPUT',
        pin: findPinForSignalNames(pins, ['uart_rx', 'rx'], 'INPUT'),
      },
      {
        portId: 'key1_pin',
        label: 'KEY1 Input',
        preferredNames: ['rst_n', 'key1'],
        direction: 'INPUT',
        pin: findPinForSignalNames(pins, ['rst_n', 'key1'], 'INPUT'),
      },
    ];
  }
  if (node.blockId === 'j20_outputs') {
    return [
      {
        portId: 'led_in',
        label: 'LED1 Output',
        preferredNames: ['led_status', 'led1', 'led'],
        direction: 'OUTPUT',
        pin: findPinForSignalNames(pins, ['led_status', 'led1', 'led'], 'OUTPUT'),
      },
      {
        portId: 'uart_tx_in',
        label: 'UART TX',
        preferredNames: ['uart_tx', 'tx'],
        direction: 'OUTPUT',
        pin: findPinForSignalNames(pins, ['uart_tx', 'tx'], 'OUTPUT'),
      },
    ];
  }
  if (node.blockId === 'hub75_j1_output') {
    const names = [
      'hub75_r0', 'hub75_g0', 'hub75_b0',
      'hub75_r1', 'hub75_g1', 'hub75_b1',
      'hub75_a', 'hub75_clk', 'hub75_lat', 'hub75_oe',
    ];
    return names.map((name) => ({
      portId: name,
      label: name.toUpperCase(),
      preferredNames: [name],
      direction: 'OUTPUT' as const,
      pin: findPinForSignalNames(pins, [name], 'OUTPUT'),
    }));
  }
  return [];
}

/**
 * Returns live node title & port pin hints derived directly from project.pins
 * so Canvas never shows stale hard-coded pin coordinates.
 */
export function resolveLiveNodeHeader(
  node: CanvasNode,
  fallbackTitle: string,
  pins: PinAssignment[]
): string {
  if (node.blockId === 'ice_input_pin' || node.blockId === 'ice_output_pin') {
    const matched = findPrimaryPinForNode(pins, node);
    if (matched) {
      return formatIoNodeTitle(node, matched.signalName, matched.physicalPin);
    }
    return node.titleOverride || fallbackTitle;
  }
  return node.titleOverride || fallbackTitle;
}

export function resolveLivePortsWithPinHints(
  node: CanvasNode,
  ports: IpPort[],
  pins: PinAssignment[]
): IpPort[] {
  if (
    node.blockId !== 'board_colorlight_5a75e' &&
    node.blockId !== 'j19_inputs' &&
    node.blockId !== 'j20_outputs'
  ) {
    return ports;
  }
  const bindings = getLinkedPinBindingsForNode(node, pins);
  const byPort = new Map(bindings.map((b) => [b.portId, b]));
  return ports.map((port) => {
    const b = byPort.get(port.id);
    if (!b?.pin) return port;
    return {
      ...port,
      pinHint: normalizePinSite(b.pin.physicalPin),
    };
  });
}

/**
 * Updates board revision while remapping existing pins and syncing Canvas nodes.
 */
export function switchBoardRevisionSynced(
  project: FpgaProject,
  nextRev: BoardRevision,
  defaultPinsForNextRev: PinAssignment[]
): FpgaProject {
  const prevBoard = COLORLIGHT_BOARDS[project.boardRevision];
  const nextBoard = COLORLIGHT_BOARDS[nextRev];

  const hasCustomIceIo = project.nodes.some(
    (n) => n.blockId === 'ice_input_pin' || n.blockId === 'ice_output_pin'
  );

  let nextPins: PinAssignment[];
  if (hasCustomIceIo) {
    // Remap onboard special pins (OSC / LED1 / KEY1) and HUB75 J1-J16 pins while preserving signal names
    const prevHubByBall = new Map<string, { headerId: string; key: keyof typeof prevBoard.hub75Headers[0]['pins'] }>();
    for (const h of prevBoard.hub75Headers) {
      for (const [k, v] of Object.entries(h.pins)) {
        prevHubByBall.set(normalizePinSite(v), {
          headerId: h.id,
          key: k as keyof typeof prevBoard.hub75Headers[0]['pins'],
        });
      }
    }
    nextPins = project.pins.map((pin) => {
      const curBall = normalizePinSite(pin.physicalPin);
      let mappedBall = curBall;
      if (curBall === normalizePinSite(prevBoard.oscPin)) {
        mappedBall = nextBoard.oscPin;
      } else if (curBall === normalizePinSite(prevBoard.led1Pin)) {
        mappedBall = nextBoard.led1Pin;
      } else if (curBall === normalizePinSite(prevBoard.key1Pin)) {
        mappedBall = nextBoard.key1Pin;
      } else {
        const hubRef = prevHubByBall.get(curBall);
        if (hubRef) {
          const nextHeader = nextBoard.hub75Headers.find((h) => h.id === hubRef.headerId);
          if (nextHeader) mappedBall = nextHeader.pins[hubRef.key];
        }
      }
      const meta = describeBoardPin(nextRev, mappedBall, pin.direction);
      return {
        ...pin,
        physicalPin: normalizePinSite(mappedBall),
        connector: meta.connector,
        bufferType: meta.bufferType,
        isHub75: meta.isHub75,
      };
    });
  } else {
    nextPins = defaultPinsForNextRev;
  }

  return syncCanvasNodesFromPins({
    ...project,
    boardRevision: nextRev,
    pins: nextPins,
    pllConfig: { ...project.pllConfig, clkinPin: nextBoard.oscPin },
  });
}

/**
 * Returns non-locked PinAssignment rows not referenced by any Canvas I/O node.
 * Only activates for schematics that explicitly model pads with ice_input_pin / ice_output_pin blocks.
 */
export function getUnusedPins(project: FpgaProject): PinAssignment[] {
  const ioNodes = project.nodes.filter(
    (n) => n.blockId === 'ice_input_pin' || n.blockId === 'ice_output_pin'
  );
  if (ioNodes.length === 0) return [];

  const hasHub75Block = project.nodes.some((n) => n.blockId === 'hub75_j1_output');
  const usedPinIds = new Set<string>();
  const usedSignals = new Set<string>();

  for (const node of ioNodes) {
    if (node.id === 'ice-sys-clk') usedPinIds.add('pin_sysclk');
    const primary = findPrimaryPinForNode(project.pins, node);
    if (primary) usedPinIds.add(primary.id);
    for (const sig of getNodeSignalList(node)) {
      usedSignals.add(sig.toLowerCase());
    }
  }

  for (const node of project.nodes) {
    if (
      node.blockId === 'board_colorlight_5a75e' ||
      node.blockId === 'j19_inputs' ||
      node.blockId === 'j20_outputs'
    ) {
      for (const b of getLinkedPinBindingsForNode(node, project.pins)) {
        if (b.pin) usedPinIds.add(b.pin.id);
      }
    }
  }

  return project.pins.filter((pin) => {
    if (pin.locked) return false;
    if (usedPinIds.has(pin.id)) return false;
    if (usedSignals.has(pin.signalName.toLowerCase())) return false;
    if (hasHub75Block && pin.isHub75) return false;
    return true;
  });
}
