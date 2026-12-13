import { IpPort } from '../types/fpga';

export interface ParsedPortSlice {
  baseId: string;
  isSlice: boolean;
  msb: number;
  lsb: number;
  width: number;
}

export interface ExpandedSubPort extends IpPort {
  parentPortId: string;
  shortLabel: string;
  msb: number;
  lsb: number;
}

export function parsePortSliceId(portId: string): ParsedPortSlice {
  const rangeMatch = portId.match(/^(.+?)\[(\d+):(\d+)\]$/);
  if (rangeMatch) {
    const msb = Number(rangeMatch[2]);
    const lsb = Number(rangeMatch[3]);
    const hi = Math.max(msb, lsb);
    const lo = Math.min(msb, lsb);
    return {
      baseId: rangeMatch[1],
      isSlice: true,
      msb: hi,
      lsb: lo,
      width: hi - lo + 1,
    };
  }

  const bitMatch = portId.match(/^(.+?)\[(\d+)\]$/);
  if (bitMatch) {
    const bit = Number(bitMatch[2]);
    return {
      baseId: bitMatch[1],
      isSlice: true,
      msb: bit,
      lsb: bit,
      width: 1,
    };
  }

  return {
    baseId: portId,
    isSlice: false,
    msb: 0,
    lsb: 0,
    width: 0,
  };
}

export function resolvePortWithSlice(
  ports: IpPort[],
  portId: string
): { basePort: IpPort; effectivePort: IpPort; slice: ParsedPortSlice } | null {
  const exact = ports.find((p) => p.id === portId);
  if (exact) {
    return {
      basePort: exact,
      effectivePort: exact,
      slice: {
        baseId: exact.id,
        isSlice: false,
        msb: Math.max(0, exact.width - 1),
        lsb: 0,
        width: exact.width,
      },
    };
  }

  const slice = parsePortSliceId(portId);
  if (!slice.isSlice) return null;

  const basePort = ports.find((p) => p.id === slice.baseId);
  if (!basePort) return null;
  if (slice.msb >= basePort.width || slice.lsb < 0 || slice.msb < slice.lsb) return null;

  return {
    basePort,
    effectivePort: {
      id: portId,
      name: portId,
      direction: basePort.direction,
      width: slice.width,
      type: slice.width === 1 ? 'bit' : basePort.type,
      pinHint: basePort.pinHint,
      description: basePort.description,
    },
    slice,
  };
}

const KNOWN_INTERFACE_BIT_NAMES: Record<string, string[]> = {
  hub75_rgb: ['r0', 'g0', 'b0', 'r1', 'g1', 'b1'],
  hub75_sync: ['a', 'clk', 'lat', 'oe'],
};

export function getExpandedSubPorts(parentPort: IpPort): ExpandedSubPort[] {
  if (parentPort.width <= 1) return [];

  const cleanBaseName = parentPort.name.replace(/\[\d+(?::\d+)?\]$/, '');
  const namedBits = KNOWN_INTERFACE_BIT_NAMES[parentPort.id];

  // Expand bit-by-bit for widths <= 12 (all standard control/RGB/address buses)
  if (parentPort.width <= 12) {
    const out: ExpandedSubPort[] = [];
    for (let i = 0; i < parentPort.width; i++) {
      const bitAlias = namedBits?.[i];
      const subId = `${parentPort.id}[${i}]`;
      out.push({
        id: subId,
        name: bitAlias ? `${bitAlias} [${i}]` : `${cleanBaseName}[${i}]`,
        shortLabel: bitAlias ? `${bitAlias} [${i}]` : `[${i}]`,
        direction: parentPort.direction,
        width: 1,
        type: 'bit',
        parentPortId: parentPort.id,
        msb: i,
        lsb: i,
      });
    }
    return out;
  }

  // Expand into 8-bit byte-lane slices for wide data buses (16-bit, 24-bit, 32-bit, etc.)
  const out: ExpandedSubPort[] = [];
  for (let lsb = 0; lsb < parentPort.width; lsb += 8) {
    const msb = Math.min(parentPort.width - 1, lsb + 7);
    const sliceSuffix = msb === lsb ? `[${lsb}]` : `[${msb}:${lsb}]`;
    const sliceWidth = msb - lsb + 1;
    out.push({
      id: `${parentPort.id}${sliceSuffix}`,
      name: `${cleanBaseName}${sliceSuffix}`,
      shortLabel: sliceSuffix,
      direction: parentPort.direction,
      width: sliceWidth,
      type: sliceWidth === 1 ? 'bit' : parentPort.type,
      parentPortId: parentPort.id,
      msb,
      lsb,
    });
  }
  return out;
}
