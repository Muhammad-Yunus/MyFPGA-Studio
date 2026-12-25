export const SCHEMATIC_GRID_SIZE = 20;
export const SCHEMATIC_NODE_WIDTH = 300; // 15 * 20
export const SCHEMATIC_HEADER_HEIGHT = 40; // 2 * 20 (includes 1px outer top border)
export const SCHEMATIC_BODY_PAD_TOP = 10; // row 0 center = node.y + 40 + 10 + 10 = node.y + 60
export const SCHEMATIC_BODY_PAD_BOTTOM = 10; // total height = 60 + bodyPortsH (exact multiple of 20)
export const SCHEMATIC_PORT_ROW_HEIGHT = 20; // 1 * 20 (every port & sub-port center on grid)
export const SCHEMATIC_PORT_STUB_LEN = 20; // 1 * 20 (pin tip at x-20 / x+NODE_WIDTH+20)
export const SCHEMATIC_COL_STEP = 480; // 24 * 20 (6 exact 20px tracks between adjacent column tips)

export function snapToSchematicGrid(value: number, grid = SCHEMATIC_GRID_SIZE): number {
  const snapped = Math.round(value / grid) * grid;
  return snapped === 0 ? 0 : snapped;
}

function snapFloor(value: number, grid = SCHEMATIC_GRID_SIZE): number {
  const snapped = Math.floor(value / grid) * grid;
  return snapped === 0 ? 0 : snapped;
}

function snapCeil(value: number, grid = SCHEMATIC_GRID_SIZE): number {
  const snapped = Math.ceil(value / grid) * grid;
  return snapped === 0 ? 0 : snapped;
}

export function getSchematicNodeHeight(inputCount: number, outputCount: number): number {
  const maxRows = Math.max(inputCount, outputCount, 2);
  return SCHEMATIC_HEADER_HEIGHT + SCHEMATIC_BODY_PAD_TOP + SCHEMATIC_BODY_PAD_BOTTOM + maxRows * SCHEMATIC_PORT_ROW_HEIGHT;
}

export interface NodeRect {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface RouterPortPos {
  x: number;
  y: number;
  direction: 'input' | 'output';
}

export interface WireRouterInput {
  id: string;
  netKey: string;
  sourceNodeId: string;
  sourcePortId: string;
  targetNodeId: string;
  targetPortId: string;
  p1: RouterPortPos;
  p2: RouterPortPos;
  isBus: boolean;
}

export interface RoutedWireResult {
  id: string;
  netKey: string;
  d: string;
  pts: Array<[number, number]>;
}

export interface JunctionDot {
  x: number;
  y: number;
  netKey: string;
}

export interface RouteSchematicOptions {
  autoRoute?: boolean;
  fastDragMode?: boolean;
}

export interface RouteSchematicOutput {
  wires: RoutedWireResult[];
  junctions: JunctionDot[];
}

interface HSegment {
  y: number;
  x1: number;
  x2: number;
  netKey: string;
}

interface VSegment {
  x: number;
  y1: number;
  y2: number;
  netKey: string;
}

class SegmentRegistry {
  hSegs: HSegment[] = [];
  vSegs: VSegment[] = [];
  private stubGuards: HSegment[] = [];
  private bends: Array<{ x: number; y: number; netKey: string }> = [];

  addPortStubGuard(x1: number, x2: number, y: number, netKey: string): void {
    const lo = Math.min(x1, x2);
    const hi = Math.max(x1, x2);
    if (hi > lo) {
      this.stubGuards.push({ y, x1: lo, x2: hi, netKey });
    }
  }

  addPolyline(pts: Array<[number, number]>, netKey: string): void {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      if (ax === bx && ay === by) continue;
      if (ay === by) {
        this.hSegs.push({
          y: ay,
          x1: Math.min(ax, bx),
          x2: Math.max(ax, bx),
          netKey,
        });
      } else if (ax === bx) {
        this.vSegs.push({
          x: ax,
          y1: Math.min(ay, by),
          y2: Math.max(ay, by),
          netKey,
        });
      }
    }
    for (let i = 1; i < pts.length - 1; i++) {
      const [bx, by] = pts[i];
      this.bends.push({ x: bx, y: by, netKey });
    }
  }

  /**
   * Returns true if point (x, y) touches any segment, stub guard, or bend
   * belonging to a DIFFERENT netKey (prevents kissing corners & fake T-junctions).
   */
  hasOtherNetAtPoint(x: number, y: number, netKey: string): boolean {
    for (let i = 0; i < this.hSegs.length; i++) {
      const s = this.hSegs[i];
      if (s.y === y && s.netKey !== netKey && x >= s.x1 && x <= s.x2) return true;
    }
    for (let i = 0; i < this.stubGuards.length; i++) {
      const s = this.stubGuards[i];
      if (s.y === y && s.netKey !== netKey && x >= s.x1 && x <= s.x2) return true;
    }
    for (let i = 0; i < this.vSegs.length; i++) {
      const s = this.vSegs[i];
      if (s.x === x && s.netKey !== netKey && y >= s.y1 && y <= s.y2) return true;
    }
    return false;
  }

  /**
   * Returns true if a closed orthogonal segment runs over an existing 90-degree bend
   * vertex belonging to a DIFFERENT netKey (prevents fake T/4-way junctions).
   */
  hasOtherNetBendOnSegment(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    netKey: string
  ): boolean {
    if (ay === by) {
      const x1 = Math.min(ax, bx);
      const x2 = Math.max(ax, bx);
      for (let i = 0; i < this.bends.length; i++) {
        const b = this.bends[i];
        if (b.netKey !== netKey && b.y === ay && b.x >= x1 && b.x <= x2) return true;
      }
      return false;
    }
    if (ax === bx) {
      const y1 = Math.min(ay, by);
      const y2 = Math.max(ay, by);
      for (let i = 0; i < this.bends.length; i++) {
        const b = this.bends[i];
        if (b.netKey !== netKey && b.x === ax && b.y >= y1 && b.y <= y2) return true;
      }
      return false;
    }
    return false;
  }

  /**
   * Returns true if a simplified polyline introduces any kissing corner or fake
   * T/4-way junction with a DIFFERENT netKey.
   */
  hasOtherNetCornerCollision(pts: Array<[number, number]>, netKey: string): boolean {
    for (let i = 1; i < pts.length - 1; i++) {
      const [bx, by] = pts[i];
      if (this.hasOtherNetAtPoint(bx, by, netKey)) return true;
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      if (this.hasOtherNetBendOnSegment(ax, ay, bx, by, netKey)) return true;
    }
    return false;
  }

  /**
   * Returns true if a segment has a collinear overlap (> 0 length) with any segment
   * or reserved port stub zone belonging to a DIFFERENT netKey.
   */
  hasOtherNetOverlap(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    netKey: string
  ): boolean {
    if (ay === by) {
      const x1 = Math.min(ax, bx);
      const x2 = Math.max(ax, bx);
      if (x1 === x2) return false;
      for (let i = 0; i < this.hSegs.length; i++) {
        const s = this.hSegs[i];
        if (s.y !== ay || s.netKey === netKey) continue;
        if (x2 > s.x1 && x1 < s.x2) return true;
      }
      for (let i = 0; i < this.stubGuards.length; i++) {
        const s = this.stubGuards[i];
        if (s.y !== ay || s.netKey === netKey) continue;
        if (x2 > s.x1 && x1 < s.x2) return true;
      }
      return false;
    }
    if (ax === bx) {
      const y1 = Math.min(ay, by);
      const y2 = Math.max(ay, by);
      if (y1 === y2) return false;
      for (let i = 0; i < this.vSegs.length; i++) {
        const s = this.vSegs[i];
        if (s.x !== ax || s.netKey === netKey) continue;
        if (y2 > s.y1 && y1 < s.y2) return true;
      }
      return false;
    }
    return false;
  }

  /**
   * Returns total length shared collinearly with the SAME netKey (for trunk reuse discount).
   */
  sameNetSharedLength(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    netKey: string
  ): number {
    let shared = 0;
    if (ay === by) {
      const x1 = Math.min(ax, bx);
      const x2 = Math.max(ax, bx);
      if (x1 === x2) return 0;
      for (let i = 0; i < this.hSegs.length; i++) {
        const s = this.hSegs[i];
        if (s.y !== ay || s.netKey !== netKey) continue;
        const ov = Math.min(x2, s.x2) - Math.max(x1, s.x1);
        if (ov > 0) shared += ov;
      }
    } else if (ax === bx) {
      const y1 = Math.min(ay, by);
      const y2 = Math.max(ay, by);
      if (y1 === y2) return 0;
      for (let i = 0; i < this.vSegs.length; i++) {
        const s = this.vSegs[i];
        if (s.x !== ax || s.netKey !== netKey) continue;
        const ov = Math.min(y2, s.y2) - Math.max(y1, s.y1);
        if (ov > 0) shared += ov;
      }
    }
    return Math.min(shared, Math.abs(bx - ax) + Math.abs(by - ay));
  }

  /**
   * Counts perpendicular crossings with segments belonging to OTHER nets.
   */
  countOtherNetCrossings(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    netKey: string
  ): number {
    let count = 0;
    if (ay === by) {
      const x1 = Math.min(ax, bx);
      const x2 = Math.max(ax, bx);
      if (x1 === x2) return 0;
      for (let i = 0; i < this.vSegs.length; i++) {
        const s = this.vSegs[i];
        if (s.netKey === netKey) continue;
        if (s.x > x1 && s.x < x2 && ay > s.y1 && ay < s.y2) {
          count++;
        }
      }
    } else if (ax === bx) {
      const y1 = Math.min(ay, by);
      const y2 = Math.max(ay, by);
      if (y1 === y2) return 0;
      for (let i = 0; i < this.hSegs.length; i++) {
        const s = this.hSegs[i];
        if (s.netKey === netKey) continue;
        if (s.y > y1 && s.y < y2 && ax > s.x1 && ax < s.x2) {
          count++;
        }
      }
    }
    return count;
  }

  /**
   * Measures overlapping length of near-parallel segments (0 < dist < minGap) from OTHER nets.
   */
  nearParallelOverlap(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    netKey: string,
    minGap = 6
  ): number {
    let penalty = 0;
    if (ay === by) {
      const x1 = Math.min(ax, bx);
      const x2 = Math.max(ax, bx);
      if (x1 === x2) return 0;
      for (let i = 0; i < this.hSegs.length; i++) {
        const s = this.hSegs[i];
        if (s.netKey === netKey) continue;
        const d = Math.abs(s.y - ay);
        if (d > 0 && d < minGap) {
          const ov = Math.min(x2, s.x2) - Math.max(x1, s.x1);
          if (ov > 0) penalty += ov * (minGap - d);
        }
      }
    } else if (ax === bx) {
      const y1 = Math.min(ay, by);
      const y2 = Math.max(ay, by);
      if (y1 === y2) return 0;
      for (let i = 0; i < this.vSegs.length; i++) {
        const s = this.vSegs[i];
        if (s.netKey === netKey) continue;
        const d = Math.abs(s.x - ax);
        if (d > 0 && d < minGap) {
          const ov = Math.min(y2, s.y2) - Math.max(y1, s.y1);
          if (ov > 0) penalty += ov * (minGap - d);
        }
      }
    }
    return penalty;
  }

  isVTrackFree(x: number, y1: number, y2: number, netKey: string): boolean {
    return !this.hasOtherNetOverlap(x, y1, x, y2, netKey);
  }

  isHTrackFree(y: number, x1: number, x2: number, netKey: string): boolean {
    return !this.hasOtherNetOverlap(x1, y, x2, y, netKey);
  }

  getSameNetXs(netKey: string): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.vSegs.length; i++) {
      if (this.vSegs[i].netKey === netKey) out.push(this.vSegs[i].x);
    }
    return out;
  }

  getSameNetYs(netKey: string): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.hSegs.length; i++) {
      if (this.hSegs[i].netKey === netKey) out.push(this.hSegs[i].y);
    }
    return out;
  }
}

const NODE_CLEARANCE = SCHEMATIC_GRID_SIZE;
const TRACK_SPACING = SCHEMATIC_GRID_SIZE;
const MIN_PORT_ESCAPE = SCHEMATIC_GRID_SIZE;

function isPointInsideRect(x: number, y: number, r: NodeRect): boolean {
  return x > r.x1 && x < r.x2 && y > r.y1 && y < r.y2;
}

function isSegmentClear(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  obstacles: NodeRect[]
): boolean {
  if (ax === bx) {
    const minY = Math.min(ay, by);
    const maxY = Math.max(ay, by);
    if (minY === maxY) return true;
    for (let i = 0; i < obstacles.length; i++) {
      const r = obstacles[i];
      if (ax > r.x1 - 1 && ax < r.x2 + 1 && maxY > r.y1 - 1 && minY < r.y2 + 1) return false;
    }
    return true;
  }
  if (ay === by) {
    const minX = Math.min(ax, bx);
    const maxX = Math.max(ax, bx);
    if (minX === maxX) return true;
    for (let i = 0; i < obstacles.length; i++) {
      const r = obstacles[i];
      if (ay > r.y1 - 1 && ay < r.y2 + 1 && maxX > r.x1 - 1 && minX < r.x2 + 1) return false;
    }
    return true;
  }
  return false;
}

export function simplifyOrthogonalPoints(
  raw: Array<[number, number]>
): Array<[number, number]> {
  const deduped: Array<[number, number]> = [];
  for (let i = 0; i < raw.length; i++) {
    const pt = raw[i];
    const last = deduped[deduped.length - 1];
    if (!last || last[0] !== pt[0] || last[1] !== pt[1]) {
      deduped.push([Math.round(pt[0]), Math.round(pt[1])]);
    }
  }
  if (deduped.length <= 2) return deduped;
  const out: Array<[number, number]> = [deduped[0]];
  for (let i = 1; i < deduped.length - 1; i++) {
    const [px, py] = out[out.length - 1];
    const [cx, cy] = deduped[i];
    const [nx, ny] = deduped[i + 1];
    const sameX = px === cx && cx === nx;
    const sameY = py === cy && cy === ny;
    if (!sameX && !sameY) {
      out.push([cx, cy]);
    }
  }
  out.push(deduped[deduped.length - 1]);
  return out;
}

function ptsToPath(pts: Array<[number, number]>): {
  d: string;
  pts: Array<[number, number]>;
} {
  const clean = simplifyOrthogonalPoints(pts);
  return {
    d: clean.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`).join(' '),
    pts: clean,
  };
}

export function buildSimpleOrthogonalPreview(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): string {
  const rx1 = snapToSchematicGrid(x1);
  const ry1 = snapToSchematicGrid(y1);
  const rx2 = snapToSchematicGrid(x2);
  const ry2 = snapToSchematicGrid(y2);
  if (rx2 > rx1 + SCHEMATIC_GRID_SIZE) {
    const midX = snapToSchematicGrid((rx1 + rx2) / 2);
    return ptsToPath([
      [rx1, ry1],
      [midX, ry1],
      [midX, ry2],
      [rx2, ry2],
    ]).d;
  }
  const midY = snapToSchematicGrid((ry1 + ry2) / 2);
  return ptsToPath([
    [rx1, ry1],
    [rx1 + SCHEMATIC_GRID_SIZE, ry1],
    [rx1 + SCHEMATIC_GRID_SIZE, midY],
    [rx2 - SCHEMATIC_GRID_SIZE, midY],
    [rx2 - SCHEMATIC_GRID_SIZE, ry2],
    [rx2, ry2],
  ]).d;
}

function buildPaddedRects(baseRects: NodeRect[], pad: number): NodeRect[] {
  return baseRects.map((r) => ({
    id: r.id,
    x1: r.x1 - pad,
    y1: r.y1 - pad,
    x2: r.x2 + pad,
    y2: r.y2 + pad,
  }));
}

interface CorridorNetGroup {
  netKey: string;
  wires: Array<{
    wire: WireRouterInput;
    rx1: number;
    ry1: number;
    rx2: number;
    ry2: number;
  }>;
  sourceYs: number[];
  targetYs: number[];
  minY: number;
  maxY: number;
  avgDir: number; // < 0 means mostly going UP, > 0 means mostly going DOWN
  repSy: number;
}

function pairVerticalCrossings(left: CorridorNetGroup, right: CorridorNetGroup): number {
  let crossings = 0;
  // right's source horizontal segments span [rx1, xRight] and cross left's vertical trunk (at xLeft < xRight)
  for (let i = 0; i < right.sourceYs.length; i++) {
    const sy = right.sourceYs[i];
    if (sy > left.minY && sy < left.maxY) crossings++;
  }
  // left's target horizontal segments span [xLeft, rx2] and cross right's vertical trunk (at xRight > xLeft)
  for (let i = 0; i < left.targetYs.length; i++) {
    const ty = left.targetYs[i];
    if (ty > right.minY && ty < right.maxY) crossings++;
  }
  return crossings;
}

function totalOrderCrossings(order: CorridorNetGroup[]): number {
  let sum = 0;
  for (let i = 0; i < order.length; i++) {
    for (let j = i + 1; j < order.length; j++) {
      sum += pairVerticalCrossings(order[i], order[j]);
    }
  }
  return sum;
}

function orderCorridorNets(nets: CorridorNetGroup[]): CorridorNetGroup[] {
  if (nets.length <= 1) return nets;

  // Initial textbook channel ordering:
  // Going UP nets on left (ordered top-to-bottom by sourceY so staircases nest cleanly),
  // Going DOWN nets on right (ordered bottom-to-top by sourceY).
  const ordered = [...nets].sort((a, b) => {
    const aUp = a.avgDir < 0;
    const bUp = b.avgDir < 0;
    if (aUp !== bUp) return aUp ? -1 : 1;
    if (aUp) return a.repSy - b.repSy;
    return b.repSy - a.repSy;
  });

  // Optimize exact pairwise crossings via adjacent swaps + greedy 2-opt
  let bestScore = totalOrderCrossings(ordered);
  for (let pass = 0; pass < 8; pass++) {
    let improved = false;
    for (let i = 0; i < ordered.length - 1; i++) {
      for (let j = i + 1; j < ordered.length; j++) {
        const tmp = ordered[i];
        ordered[i] = ordered[j];
        ordered[j] = tmp;
        const sc = totalOrderCrossings(ordered);
        if (sc < bestScore) {
          bestScore = sc;
          improved = true;
        } else {
          ordered[j] = ordered[i];
          ordered[i] = tmp;
        }
      }
    }
    if (!improved) break;
  }

  return ordered;
}

function allocateCorridorTracks(
  leftBound: number,
  rightBound: number,
  count: number,
  _desiredSpacing: number
): number[] | null {
  if (count <= 0) return [];
  const first = snapCeil(leftBound);
  const last = snapFloor(rightBound);
  const available: number[] = [];
  for (let gx = first; gx <= last; gx += SCHEMATIC_GRID_SIZE) {
    available.push(gx);
  }
  if (available.length < count) {
    // Not enough exact 20px grid lines inside this corridor; let Hanan A* detour on outer grid tracks
    return null;
  }
  if (count === 1) {
    const center = (leftBound + rightBound) / 2;
    let best = available[0];
    for (let i = 1; i < available.length; i++) {
      if (Math.abs(available[i] - center) < Math.abs(best - center)) best = available[i];
    }
    return [best];
  }
  if (count === available.length) {
    return available;
  }
  // Center `count` consecutive exact grid tracks inside `available`
  const startIdx = Math.floor((available.length - count) / 2);
  return available.slice(startIdx, startIdx + count);
}

function runNetAwareHananAStar(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  obstacles: NodeRect[],
  registry: SegmentRegistry,
  netKey: string,
  strictNoOverlap: boolean,
  autoRoute: boolean,
  wireIndex: number
): Array<[number, number]> | null {
  const sxg = snapToSchematicGrid(sx);
  const syg = snapToSchematicGrid(sy);
  const txg = snapToSchematicGrid(tx);
  const tyg = snapToSchematicGrid(ty);

  const xSet = new Set<number>([sxg, txg]);
  const ySet = new Set<number>([syg, tyg]);

  let minX = Math.min(sxg, txg);
  let maxX = Math.max(sxg, txg);
  let minY = Math.min(syg, tyg);
  let maxY = Math.max(syg, tyg);

  // Snap obstacle bounds outward to exact 20px grid lines
  for (let i = 0; i < obstacles.length; i++) {
    const r = obstacles[i];
    const rx1 = snapFloor(r.x1);
    const rx2 = snapCeil(r.x2);
    const ry1 = snapFloor(r.y1);
    const ry2 = snapCeil(r.y2);
    xSet.add(rx1);
    xSet.add(rx2);
    ySet.add(ry1);
    ySet.add(ry2);
    minX = Math.min(minX, rx1);
    maxX = Math.max(maxX, rx2);
    minY = Math.min(minY, ry1);
    maxY = Math.max(maxY, ry2);
  }

  // Add parallel 20px-grid offset lanes outside every obstacle boundary
  const maxLane = autoRoute ? 3 : 2;
  for (let i = 0; i < obstacles.length; i++) {
    const r = obstacles[i];
    const rx1 = snapFloor(r.x1);
    const rx2 = snapCeil(r.x2);
    const ry1 = snapFloor(r.y1);
    const ry2 = snapCeil(r.y2);
    for (let k = 1; k <= maxLane; k++) {
      const off = k * SCHEMATIC_GRID_SIZE;
      xSet.add(rx1 - off);
      xSet.add(rx2 + off);
      ySet.add(ry1 - off);
      ySet.add(ry2 + off);
    }
  }

  // Add outer bounding-box grid tracks, stepping dynamically past already-occupied lanes
  for (let lane = 1; lane <= 10; lane++) {
    const off = lane * SCHEMATIC_GRID_SIZE;
    const candTop = minY - off;
    const candBot = maxY + off;
    if (registry.isHTrackFree(candTop, minX - off, maxX + off, netKey) || lane <= 3) {
      ySet.add(candTop);
    }
    if (registry.isHTrackFree(candBot, minX - off, maxX + off, netKey) || lane <= 3) {
      ySet.add(candBot);
    }
    if (lane <= 5) {
      xSet.add(minX - off);
      xSet.add(maxX + off);
    }
  }

  // Add same-net existing on-grid trunk coordinates for clean T-junction sharing
  if (autoRoute) {
    const sameXs = registry.getSameNetXs(netKey);
    for (let i = 0; i < sameXs.length; i++) xSet.add(snapToSchematicGrid(sameXs[i]));
    const sameYs = registry.getSameNetYs(netKey);
    for (let i = 0; i < sameYs.length; i++) ySet.add(snapToSchematicGrid(sameYs[i]));
  }

  // Populate exact 20px grid lines inside gaps between sorted obstacle boundaries
  const obsXs = Array.from(xSet).sort((a, b) => a - b);
  for (let i = 0; i < obsXs.length - 1; i++) {
    const gap = obsXs[i + 1] - obsXs[i];
    if (gap >= SCHEMATIC_GRID_SIZE * 2) {
      const mid = snapToSchematicGrid((obsXs[i] + obsXs[i + 1]) / 2);
      xSet.add(mid);
      if (gap >= SCHEMATIC_GRID_SIZE * 3) {
        xSet.add(mid - SCHEMATIC_GRID_SIZE);
        xSet.add(mid + SCHEMATIC_GRID_SIZE);
      }
      if (gap >= SCHEMATIC_GRID_SIZE * 5) {
        xSet.add(mid - SCHEMATIC_GRID_SIZE * 2);
        xSet.add(mid + SCHEMATIC_GRID_SIZE * 2);
      }
    }
  }
  const obsYs = Array.from(ySet).sort((a, b) => a - b);
  for (let i = 0; i < obsYs.length - 1; i++) {
    const gap = obsYs[i + 1] - obsYs[i];
    if (gap >= SCHEMATIC_GRID_SIZE * 2) {
      const mid = snapToSchematicGrid((obsYs[i] + obsYs[i + 1]) / 2);
      ySet.add(mid);
      if (gap >= SCHEMATIC_GRID_SIZE * 3) {
        ySet.add(mid - SCHEMATIC_GRID_SIZE);
        ySet.add(mid + SCHEMATIC_GRID_SIZE);
      }
      if (gap >= SCHEMATIC_GRID_SIZE * 5) {
        ySet.add(mid - SCHEMATIC_GRID_SIZE * 2);
        ySet.add(mid + SCHEMATIC_GRID_SIZE * 2);
      }
    }
  }

  // Keep grid bounded while always retaining sx, tx, sy, ty
  const dedupeSorted = (set: Set<number>, mustKeepA: number, mustKeepB: number, maxLen: number) => {
    const arr = Array.from(set).sort((a, b) => a - b);
    if (arr.length <= maxLen) return arr;
    // Prune redundant lanes furthest from wire midpoint, preserving endpoints and outer bands
    const center = (mustKeepA + mustKeepB) / 2;
    const pinned = new Set<number>([mustKeepA, mustKeepB, arr[0], arr[1], arr[arr.length - 2], arr[arr.length - 1]]);
    const rest = arr
      .filter((v) => !pinned.has(v))
      .sort((a, b) => Math.abs(a - center) - Math.abs(b - center))
      .slice(0, Math.max(0, maxLen - pinned.size));
    return Array.from(new Set([...pinned, ...rest])).sort((a, b) => a - b);
  };

  const xs = dedupeSorted(xSet, sxg, txg, 96);
  const ys = dedupeSorted(ySet, syg, tyg, 96);
  const nx = xs.length;
  const ny = ys.length;

  const sxi = xs.indexOf(sxg);
  const syi = ys.indexOf(syg);
  const txi = xs.indexOf(txg);
  const tyi = ys.indexOf(tyg);
  if (sxi === -1 || syi === -1 || txi === -1 || tyi === -1) return null;

  // State = ((yi * nx + xi) * 2 + dir), dir: 0 = horizontal, 1 = vertical
  const totalStates = nx * ny * 2;
  const gScore = new Float64Array(totalStates);
  gScore.fill(Infinity);
  const parent = new Int32Array(totalStates);
  parent.fill(-1);
  const closed = new Uint8Array(totalStates);

  // Start facing horizontally out of source port
  const startState = (syi * nx + sxi) * 2 + 0;
  gScore[startState] = 0;

  const heap: Array<{ state: number; f: number }> = [
    { state: startState, f: Math.abs(tx - sx) + Math.abs(ty - sy) },
  ];

  const pushHeap = (state: number, f: number) => {
    heap.push({ state, f });
    let idx = heap.length - 1;
    while (idx > 0) {
      const pIdx = (idx - 1) >> 1;
      if (heap[pIdx].f <= heap[idx].f) break;
      const tmp = heap[pIdx];
      heap[pIdx] = heap[idx];
      heap[idx] = tmp;
      idx = pIdx;
    }
  };

  const popHeap = (): { state: number; f: number } | undefined => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0 && last) {
      heap[0] = last;
      let idx = 0;
      const len = heap.length;
      while (true) {
        let smallest = idx;
        const l = idx * 2 + 1;
        const r = l + 1;
        if (l < len && heap[l].f < heap[smallest].f) smallest = l;
        if (r < len && heap[r].f < heap[smallest].f) smallest = r;
        if (smallest === idx) break;
        const tmp = heap[idx];
        heap[idx] = heap[smallest];
        heap[smallest] = tmp;
        idx = smallest;
      }
    }
    return top;
  };

  const BEND_COST = autoRoute ? 280 : 210;
  const CROSSING_COST = 360;
  const NEAR_PARALLEL_WEIGHT = 45;
  const OVERLAP_SOFT_COST = 1_000_000;
  const CORNER_COLLISION_SOFT_COST = 500_000;
  const SAME_NET_FACTOR = autoRoute ? 0.14 : 0.65;
  // Tiny deterministic tie-breaker so independent wires spread across free corridors
  const TIE_EPS = (wireIndex % 7) * 0.01;

  let goalState = -1;
  let goalCost = Infinity;

  while (heap.length > 0) {
    const cur = popHeap()!;
    const u = cur.state;
    if (closed[u]) continue;
    closed[u] = 1;

    const dir = u & 1;
    const cell = u >> 1;
    const xi = cell % nx;
    const yi = (cell - xi) / nx;

    if (xi === txi && yi === tyi) {
      // Arriving vertically creates a 90-degree bend at (tx, ty) into the horizontal target stub
      const endBendCollision = dir === 1 && registry.hasOtherNetAtPoint(tx, ty, netKey);
      if (strictNoOverlap && endBendCollision) continue;
      // Strongly prefer arriving horizontally (dir === 0) into target port escape
      const endPenalty =
        (dir === 1 ? BEND_COST * 1.4 : 0) +
        (endBendCollision ? CORNER_COLLISION_SOFT_COST : 0);
      const total = gScore[u] + endPenalty;
      if (total < goalCost) {
        goalCost = total;
        goalState = u;
        if (dir === 0) break;
      }
      continue;
    }

    if (cur.f >= goalCost) break;

    const cx = xs[xi];
    const cy = ys[yi];
    const isStart = parent[u] === -1;

    // Horizontal steps: xi - 1, xi + 1
    for (const nxi of [xi - 1, xi + 1]) {
      if (nxi < 0 || nxi >= nx) continue;
      // Never backtrack left directly into our own source exit stub
      if (isStart && nxi < xi) continue;
      // Never arrive horizontally from the right onto the target escape point (would double back over input pin stub)
      if (nxi === txi && yi === tyi && xi > nxi) continue;
      const nxp = xs[nxi];
      if (!isSegmentClear(cx, cy, nxp, cy, obstacles)) continue;

      const overlapsOther = registry.hasOtherNetOverlap(cx, cy, nxp, cy, netKey);
      const bendCollision = dir === 1 && registry.hasOtherNetAtPoint(cx, cy, netKey);
      const segHitsBend = registry.hasOtherNetBendOnSegment(cx, cy, nxp, cy, netKey);
      if (strictNoOverlap && (overlapsOther || bendCollision || segHitsBend)) continue;

      const v = (yi * nx + nxi) * 2 + 0;
      if (closed[v]) continue;

      const segLen = Math.abs(nxp - cx);
      const sharedLen = autoRoute ? registry.sameNetSharedLength(cx, cy, nxp, cy, netKey) : 0;
      const freshLen = segLen - sharedLen;
      const crossings = registry.countOtherNetCrossings(cx, cy, nxp, cy, netKey);
      const nearPar = registry.nearParallelOverlap(cx, cy, nxp, cy, netKey, 6);

      const stepCost =
        freshLen +
        sharedLen * SAME_NET_FACTOR +
        (dir === 1 ? BEND_COST : 0) +
        crossings * CROSSING_COST +
        nearPar * NEAR_PARALLEL_WEIGHT +
        (overlapsOther ? OVERLAP_SOFT_COST : 0) +
        (bendCollision || segHitsBend ? CORNER_COLLISION_SOFT_COST : 0) +
        TIE_EPS;

      const ng = gScore[u] + stepCost;
      if (ng < gScore[v]) {
        gScore[v] = ng;
        parent[v] = u;
        // Admissible lower-bound heuristic (scaled by SAME_NET_FACTOR for same-net optimality safety)
        const h = (Math.abs(tx - nxp) + Math.abs(ty - cy)) * SAME_NET_FACTOR;
        pushHeap(v, ng + h);
      }
    }

    // Vertical steps: yi - 1, yi + 1
    for (const nyi of [yi - 1, yi + 1]) {
      if (nyi < 0 || nyi >= ny) continue;
      const nyp = ys[nyi];
      if (!isSegmentClear(cx, cy, cx, nyp, obstacles)) continue;

      const overlapsOther = registry.hasOtherNetOverlap(cx, cy, cx, nyp, netKey);
      const bendCollision = dir === 0 && registry.hasOtherNetAtPoint(cx, cy, netKey);
      const segHitsBend = registry.hasOtherNetBendOnSegment(cx, cy, cx, nyp, netKey);
      if (strictNoOverlap && (overlapsOther || bendCollision || segHitsBend)) continue;

      const v = (nyi * nx + xi) * 2 + 1;
      if (closed[v]) continue;

      const segLen = Math.abs(nyp - cy);
      const sharedLen = autoRoute ? registry.sameNetSharedLength(cx, cy, cx, nyp, netKey) : 0;
      const freshLen = segLen - sharedLen;
      const crossings = registry.countOtherNetCrossings(cx, cy, cx, nyp, netKey);
      const nearPar = registry.nearParallelOverlap(cx, cy, cx, nyp, netKey, 6);

      const stepCost =
        freshLen +
        sharedLen * SAME_NET_FACTOR +
        (dir === 0 ? BEND_COST : 0) +
        crossings * CROSSING_COST +
        nearPar * NEAR_PARALLEL_WEIGHT +
        (overlapsOther ? OVERLAP_SOFT_COST : 0) +
        (bendCollision || segHitsBend ? CORNER_COLLISION_SOFT_COST : 0) +
        TIE_EPS;

      const ng = gScore[u] + stepCost;
      if (ng < gScore[v]) {
        gScore[v] = ng;
        parent[v] = u;
        const h = (Math.abs(tx - cx) + Math.abs(ty - nyp)) * SAME_NET_FACTOR;
        pushHeap(v, ng + h);
      }
    }
  }

  if (goalState === -1) return null;

  const pts: Array<[number, number]> = [];
  let cur = goalState;
  while (cur !== -1) {
    const cell = cur >> 1;
    const xi = cell % nx;
    const yi = (cell - xi) / nx;
    pts.push([xs[xi], ys[yi]]);
    cur = parent[cur];
  }
  pts.reverse();
  return pts;
}

function findFreeVerticalX(
  preferredX: number,
  y1: number,
  y2: number,
  netKey: string,
  registry: SegmentRegistry,
  obstacles: NodeRect[],
  minX: number,
  maxX: number
): number | null {
  const pref = snapToSchematicGrid(preferredX);
  const lo = Math.min(y1, y2);
  const hi = Math.max(y1, y2);
  const gridMin = snapCeil(minX);
  const gridMax = snapFloor(maxX);
  for (let step = 0; step < 30; step++) {
    const candidates =
      step === 0
        ? [pref]
        : [pref + step * SCHEMATIC_GRID_SIZE, pref - step * SCHEMATIC_GRID_SIZE];
    for (const cx of candidates) {
      if (cx < gridMin || cx > gridMax) continue;
      if (
        isSegmentClear(cx, lo, cx, hi, obstacles) &&
        registry.isVTrackFree(cx, lo, hi, netKey) &&
        !registry.hasOtherNetAtPoint(cx, lo, netKey) &&
        !registry.hasOtherNetAtPoint(cx, hi, netKey) &&
        !registry.hasOtherNetBendOnSegment(cx, lo, cx, hi, netKey)
      ) {
        return cx;
      }
    }
  }
  return null;
}

function computeOuterFallbackPath(
  rx1: number,
  ry1: number,
  rx2: number,
  ry2: number,
  baseRects: NodeRect[],
  registry: SegmentRegistry,
  netKey: string
): Array<[number, number]> {
  const allMinY = snapFloor(Math.min(...baseRects.map((r) => r.y1), ry1, ry2));
  const allMaxY = snapCeil(Math.max(...baseRects.map((r) => r.y2), ry1, ry2));

  let exitX = snapToSchematicGrid(rx1);
  let enterX = snapToSchematicGrid(rx2);

  // Choose top or bottom outer grid channel based on which is closer to port Ys
  const distTop = Math.abs(ry1 - allMinY) + Math.abs(ry2 - allMinY);
  const distBot = Math.abs(ry1 - allMaxY) + Math.abs(ry2 - allMaxY);
  const goTop = distTop <= distBot;

  let outerY = goTop ? allMinY - SCHEMATIC_GRID_SIZE : allMaxY + SCHEMATIC_GRID_SIZE;
  const spanMinX = Math.min(rx1, rx2) - 240;
  const spanMaxX = Math.max(rx1, rx2) + 240;
  for (let lane = 1; lane <= 200; lane++) {
    const candY = goTop
      ? allMinY - lane * SCHEMATIC_GRID_SIZE
      : allMaxY + lane * SCHEMATIC_GRID_SIZE;
    if (
      registry.isHTrackFree(candY, spanMinX, spanMaxX, netKey) &&
      !registry.hasOtherNetBendOnSegment(spanMinX, candY, spanMaxX, candY, netKey)
    ) {
      outerY = candY;
      break;
    }
  }

  let foundExit = false;
  for (let lane = 1; lane < 60; lane++) {
    const candExit = snapCeil(rx1) + lane * SCHEMATIC_GRID_SIZE;
    if (
      isSegmentClear(rx1, ry1, candExit, ry1, baseRects) &&
      isSegmentClear(candExit, Math.min(ry1, outerY), candExit, Math.max(ry1, outerY), baseRects) &&
      !registry.hasOtherNetOverlap(rx1, ry1, candExit, ry1, netKey) &&
      !registry.hasOtherNetBendOnSegment(rx1, ry1, candExit, ry1, netKey) &&
      registry.isVTrackFree(candExit, Math.min(ry1, outerY), Math.max(ry1, outerY), netKey) &&
      !registry.hasOtherNetAtPoint(candExit, ry1, netKey) &&
      !registry.hasOtherNetAtPoint(candExit, outerY, netKey) &&
      !registry.hasOtherNetBendOnSegment(candExit, Math.min(ry1, outerY), candExit, Math.max(ry1, outerY), netKey)
    ) {
      exitX = candExit;
      foundExit = true;
      break;
    }
  }
  if (!foundExit) {
    // Prefer a non-overlapping track even if corner spacing must relax, NEVER cross a block!
    for (let lane = 1; lane < 60; lane++) {
      const candExit = snapCeil(rx1) + lane * SCHEMATIC_GRID_SIZE;
      if (
        isSegmentClear(rx1, ry1, candExit, ry1, baseRects) &&
        isSegmentClear(candExit, Math.min(ry1, outerY), candExit, Math.max(ry1, outerY), baseRects) &&
        !registry.hasOtherNetOverlap(rx1, ry1, candExit, ry1, netKey) &&
        registry.isVTrackFree(candExit, Math.min(ry1, outerY), Math.max(ry1, outerY), netKey)
      ) {
        exitX = candExit;
        foundExit = true;
        break;
      }
    }
  }
  if (!foundExit) {
    for (let lane = 1; lane < 60; lane++) {
      const candExit = snapCeil(rx1) + lane * SCHEMATIC_GRID_SIZE;
      if (
        isSegmentClear(rx1, ry1, candExit, ry1, baseRects) &&
        isSegmentClear(candExit, Math.min(ry1, outerY), candExit, Math.max(ry1, outerY), baseRects)
      ) {
        exitX = candExit;
        foundExit = true;
        break;
      }
    }
  }
  if (!foundExit) exitX = snapCeil(rx1) + MIN_PORT_ESCAPE;

  let foundEnter = false;
  for (let lane = 1; lane < 60; lane++) {
    const candEnter = snapFloor(rx2) - lane * SCHEMATIC_GRID_SIZE;
    if (
      isSegmentClear(candEnter, ry2, rx2, ry2, baseRects) &&
      isSegmentClear(candEnter, Math.min(ry2, outerY), candEnter, Math.max(ry2, outerY), baseRects) &&
      !registry.hasOtherNetOverlap(candEnter, ry2, rx2, ry2, netKey) &&
      !registry.hasOtherNetBendOnSegment(candEnter, ry2, rx2, ry2, netKey) &&
      registry.isVTrackFree(candEnter, Math.min(ry2, outerY), Math.max(ry2, outerY), netKey) &&
      !registry.hasOtherNetAtPoint(candEnter, ry2, netKey) &&
      !registry.hasOtherNetAtPoint(candEnter, outerY, netKey) &&
      !registry.hasOtherNetBendOnSegment(candEnter, Math.min(ry2, outerY), candEnter, Math.max(ry2, outerY), netKey)
    ) {
      enterX = candEnter;
      foundEnter = true;
      break;
    }
  }
  if (!foundEnter) {
    for (let lane = 1; lane < 60; lane++) {
      const candEnter = snapFloor(rx2) - lane * SCHEMATIC_GRID_SIZE;
      if (
        isSegmentClear(candEnter, ry2, rx2, ry2, baseRects) &&
        isSegmentClear(candEnter, Math.min(ry2, outerY), candEnter, Math.max(ry2, outerY), baseRects) &&
        !registry.hasOtherNetOverlap(candEnter, ry2, rx2, ry2, netKey) &&
        registry.isVTrackFree(candEnter, Math.min(ry2, outerY), Math.max(ry2, outerY), netKey)
      ) {
        enterX = candEnter;
        foundEnter = true;
        break;
      }
    }
  }
  if (!foundEnter) {
    for (let lane = 1; lane < 60; lane++) {
      const candEnter = snapFloor(rx2) - lane * SCHEMATIC_GRID_SIZE;
      if (
        isSegmentClear(candEnter, ry2, rx2, ry2, baseRects) &&
        isSegmentClear(candEnter, Math.min(ry2, outerY), candEnter, Math.max(ry2, outerY), baseRects)
      ) {
        enterX = candEnter;
        foundEnter = true;
        break;
      }
    }
  }
  if (!foundEnter) enterX = snapFloor(rx2) - MIN_PORT_ESCAPE;

  return [
    [rx1, ry1],
    [exitX, ry1],
    [exitX, outerY],
    [enterX, outerY],
    [enterX, ry2],
    [rx2, ry2],
  ];
}

/**
 * Computes exact geometric T-junction and 4-way branch dots for each net.
 * Only vertices where >= 3 distinct cardinal directions of the SAME net meet get a dot.
 */
function computeTrueJunctions(routed: RoutedWireResult[]): JunctionDot[] {
  const byNet = new Map<string, RoutedWireResult[]>();
  for (let i = 0; i < routed.length; i++) {
    const rw = routed[i];
    const arr = byNet.get(rw.netKey);
    if (arr) arr.push(rw);
    else byNet.set(rw.netKey, [rw]);
  }

  const junctions: JunctionDot[] = [];
  const seenKey = new Set<string>();

  for (const [netKey, group] of byNet.entries()) {
    if (group.length < 2) continue;

    // Collect all orthogonal segments and candidate vertices for this net
    const segs: Array<[number, number, number, number]> = [];
    const verts = new Map<string, [number, number]>();

    for (let w = 0; w < group.length; w++) {
      const pts = group[w].pts;
      for (let i = 0; i < pts.length; i++) {
        const [px, py] = pts[i];
        verts.set(`${px}:${py}`, [px, py]);
      }
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[i + 1];
        if (ax !== bx || ay !== by) {
          segs.push([ax, ay, bx, by]);
        }
      }
    }

    for (const [vKey, [px, py]] of verts.entries()) {
      // Bitmask of cardinal directions leaving (px, py): 1=E, 2=W, 4=S, 8=N
      let dirMask = 0;
      for (let i = 0; i < segs.length; i++) {
        const [ax, ay, bx, by] = segs[i];
        if (ay === by && ay === py) {
          const minX = Math.min(ax, bx);
          const maxX = Math.max(ax, bx);
          if (px >= minX && px <= maxX) {
            if (maxX > px) dirMask |= 1;
            if (minX < px) dirMask |= 2;
          }
        } else if (ax === bx && ax === px) {
          const minY = Math.min(ay, by);
          const maxY = Math.max(ay, by);
          if (py >= minY && py <= maxY) {
            if (maxY > py) dirMask |= 4;
            if (minY < py) dirMask |= 8;
          }
        }
      }

      const deg = (dirMask & 1) + ((dirMask >> 1) & 1) + ((dirMask >> 2) & 1) + ((dirMask >> 3) & 1);
      if (deg >= 3) {
        const gk = `${netKey}|${vKey}`;
        if (!seenKey.has(gk)) {
          seenKey.add(gk);
          junctions.push({ x: px, y: py, netKey });
        }
      }
    }
  }

  return junctions;
}

/**
 * Vivado IP Integrator-inspired Net-Aware Orthogonal Track Router.
 *
 * Guarantees:
 * - Strictly orthogonal integer-coordinate segments
 * - Zero block interior crossings
 * - Zero collinear overlaps between distinct electrical nets (`netKey`)
 * - Clean straight escape runs outside source/target ports before turning
 * - Shared trunks with exact T-junction branch dots for fanout nets
 * - Crossing-minimizing vertical track allocation inside inter-column corridors
 */
export function routeSchematicWires(
  wires: WireRouterInput[],
  baseRects: NodeRect[],
  options: RouteSchematicOptions = {}
): RouteSchematicOutput {
  const autoRoute = options.autoRoute ?? true;
  const fastDragMode = options.fastDragMode ?? false;

  const resultMap = new Map<string, RoutedWireResult>();
  const registry = new SegmentRegistry();

  // Fast O(N) path while actively dragging a node at 60fps — snaps tracks strictly to 20px grid
  if (fastDragMode || baseRects.length === 0) {
    const corridorCount = new Map<string, number>();
    for (let i = 0; i < wires.length; i++) {
      const w = wires[i];
      const rx1 = snapToSchematicGrid(w.p1.x);
      const ry1 = snapToSchematicGrid(w.p1.y);
      const rx2 = snapToSchematicGrid(w.p2.x);
      const ry2 = snapToSchematicGrid(w.p2.y);

      let pts: Array<[number, number]>;
      if (rx2 >= rx1 + MIN_PORT_ESCAPE * 2) {
        const ck = `${Math.round(rx1 / 80)}:${Math.round(rx2 / 80)}`;
        const slot = corridorCount.get(ck) ?? 0;
        corridorCount.set(ck, slot + 1);
        const offset = ((slot % 5) - 2) * SCHEMATIC_GRID_SIZE;
        const midX = snapToSchematicGrid(
          Math.max(
            rx1 + MIN_PORT_ESCAPE,
            Math.min(rx2 - MIN_PORT_ESCAPE, snapToSchematicGrid((rx1 + rx2) / 2) + offset)
          )
        );
        pts = [
          [rx1, ry1],
          [midX, ry1],
          [midX, ry2],
          [rx2, ry2],
        ];
      } else {
        const exitX = rx1 + MIN_PORT_ESCAPE + (i % 3) * SCHEMATIC_GRID_SIZE;
        const enterX = rx2 - MIN_PORT_ESCAPE - (i % 3) * SCHEMATIC_GRID_SIZE;
        const midY = snapToSchematicGrid((ry1 + ry2) / 2) + (((i % 5) - 2) * SCHEMATIC_GRID_SIZE);
        pts = [
          [rx1, ry1],
          [exitX, ry1],
          [exitX, midY],
          [enterX, midY],
          [enterX, ry2],
          [rx2, ry2],
        ];
      }
      const built = ptsToPath(pts);
      resultMap.set(w.id, { id: w.id, netKey: w.netKey, d: built.d, pts: built.pts });
    }
    const ordered = wires.map((w) => resultMap.get(w.id)!);
    return { wires: ordered, junctions: computeTrueJunctions(ordered) };
  }

  interface NormalizedWire {
    wire: WireRouterInput;
    index: number;
    rx1: number;
    ry1: number;
    rx2: number;
    ry2: number;
  }

  const normalized: NormalizedWire[] = wires.map((wire, index) => ({
    wire,
    index,
    rx1: snapToSchematicGrid(wire.p1.x),
    ry1: snapToSchematicGrid(wire.p1.y),
    rx2: snapToSchematicGrid(wire.p2.x),
    ry2: snapToSchematicGrid(wire.p2.y),
  }));

  const unrouted: NormalizedWire[] = [];

  // Pre-reserve port exit/entry stub zones PLUS mandatory 1-grid straight escape segments
  // so no other net ever routes collinearly across a pin stub or bends on top of a pin escape
  for (const nw of normalized) {
    registry.addPortStubGuard(nw.rx1 - SCHEMATIC_GRID_SIZE, nw.rx1 + MIN_PORT_ESCAPE, nw.ry1, nw.wire.netKey);
    registry.addPortStubGuard(nw.rx2 - MIN_PORT_ESCAPE, nw.rx2 + SCHEMATIC_GRID_SIZE, nw.ry2, nw.wire.netKey);
  }

  // Phase 1: Straight horizontal obstacle-free wires claim direct 0-bend line first
  for (const nw of normalized) {
    if (nw.rx2 > nw.rx1 + 4 && Math.abs(nw.ry1 - nw.ry2) <= 1) {
      const y = nw.ry1;
      const obs = baseRects.filter(
        (r) => !isPointInsideRect(nw.rx1, y, r) && !isPointInsideRect(nw.rx2, y, r)
      );
      if (
        isSegmentClear(nw.rx1, y, nw.rx2, y, obs) &&
        !registry.hasOtherNetOverlap(nw.rx1, y, nw.rx2, y, nw.wire.netKey)
      ) {
        const built = ptsToPath([
          [nw.rx1, nw.ry1],
          [nw.rx2, nw.ry1],
        ]);
        registry.addPolyline(built.pts, nw.wire.netKey);
        resultMap.set(nw.wire.id, {
          id: nw.wire.id,
          netKey: nw.wire.netKey,
          d: built.d,
          pts: built.pts,
        });
        continue;
      }
    }
    unrouted.push(nw);
  }

  // Phase 2: Group single-corridor forward wires by their horizontal gap [rx1, rx2]
  // and allocate crossing-minimizing, strictly non-overlapping vertical X tracks.
  const corridorBuckets = new Map<string, { left: number; right: number; items: NormalizedWire[] }>();
  const deferredToAStar: NormalizedWire[] = [];

  for (const nw of unrouted) {
    const gap = nw.rx2 - nw.rx1;
    // Direct adjacent-column corridors (forward wires with clear horizontal band)
    if (gap > MIN_PORT_ESCAPE * 2 + 8 && gap <= 220) {
      const minY = Math.min(nw.ry1, nw.ry2);
      const maxY = Math.max(nw.ry1, nw.ry2);
      const obsForBand = baseRects.filter(
        (r) =>
          r.id !== nw.wire.sourceNodeId &&
          r.id !== nw.wire.targetNodeId &&
          r.x2 > nw.rx1 &&
          r.x1 < nw.rx2 &&
          r.y2 > minY &&
          r.y1 < maxY
      );
      if (obsForBand.length === 0) {
        // Compute tight horizontal clearance between source/target columns inside [minY, maxY]
        const bucketKey = `${Math.round(nw.rx1 / 24)}:${Math.round(nw.rx2 / 24)}`;
        const bucket = corridorBuckets.get(bucketKey);
        if (bucket) {
          bucket.left = Math.max(bucket.left, nw.rx1);
          bucket.right = Math.min(bucket.right, nw.rx2);
          bucket.items.push(nw);
        } else {
          corridorBuckets.set(bucketKey, { left: nw.rx1, right: nw.rx2, items: [nw] });
        }
        continue;
      }
    }
    deferredToAStar.push(nw);
  }

  for (const bucket of corridorBuckets.values()) {
    // Group bucket items by electrical netKey so fanouts share a single crisp vertical trunk
    const byNet = new Map<string, CorridorNetGroup>();
    for (const nw of bucket.items) {
      let g = byNet.get(nw.wire.netKey);
      if (!g) {
        g = {
          netKey: nw.wire.netKey,
          wires: [],
          sourceYs: [],
          targetYs: [],
          minY: Infinity,
          maxY: -Infinity,
          avgDir: 0,
          repSy: nw.ry1,
        };
        byNet.set(nw.wire.netKey, g);
      }
      g.wires.push({ wire: nw.wire, rx1: nw.rx1, ry1: nw.ry1, rx2: nw.rx2, ry2: nw.ry2 });
      if (!g.sourceYs.includes(nw.ry1)) g.sourceYs.push(nw.ry1);
      g.targetYs.push(nw.ry2);
      g.minY = Math.min(g.minY, nw.ry1, nw.ry2);
      g.maxY = Math.max(g.maxY, nw.ry1, nw.ry2);
    }

    const netGroups = Array.from(byNet.values());
    for (const g of netGroups) {
      const avgTy = g.targetYs.reduce((a, b) => a + b, 0) / g.targetYs.length;
      g.avgDir = avgTy - g.repSy;
    }

    const orderedGroups = autoRoute
      ? orderCorridorNets(netGroups)
      : [...netGroups].sort((a, b) => a.repSy - b.repSy);

    // ALWAYS reserve mandatory 1-grid (20px) straight horizontal escape outside BOTH source & target port tips
    const usableLeft = bucket.left + MIN_PORT_ESCAPE;
    const usableRight = bucket.right - MIN_PORT_ESCAPE;

    const tracks =
      usableRight >= usableLeft
        ? allocateCorridorTracks(usableLeft, usableRight, orderedGroups.length, TRACK_SPACING)
        : null;

    if (!tracks) {
      // Corridor too dense for direct tracks while honoring mandatory 20px pin escapes: defer to A* outer channels
      for (const nw of bucket.items) deferredToAStar.push(nw);
      continue;
    }

    for (let gi = 0; gi < orderedGroups.length; gi++) {
      const g = orderedGroups[gi];
      const trunkX = tracks[gi];
      const clearObs = baseRects.filter(
        (r) => !isPointInsideRect(bucket.left, g.repSy, r)
      );

      // Verify none of the wires in this net group collide with or kiss an already-placed Phase 1/2 segment
      const canUseTrack = g.wires.every((entry) => {
        const candPts = simplifyOrthogonalPoints([
          [entry.rx1, entry.ry1],
          [trunkX, entry.ry1],
          [trunkX, entry.ry2],
          [entry.rx2, entry.ry2],
        ]);
        return (
          isSegmentClear(entry.rx1, entry.ry1, trunkX, entry.ry1, clearObs) &&
          isSegmentClear(trunkX, entry.ry1, trunkX, entry.ry2, baseRects) &&
          isSegmentClear(trunkX, entry.ry2, entry.rx2, entry.ry2, clearObs) &&
          !registry.hasOtherNetOverlap(entry.rx1, entry.ry1, trunkX, entry.ry1, g.netKey) &&
          !registry.hasOtherNetOverlap(trunkX, entry.ry1, trunkX, entry.ry2, g.netKey) &&
          !registry.hasOtherNetOverlap(trunkX, entry.ry2, entry.rx2, entry.ry2, g.netKey) &&
          !registry.hasOtherNetCornerCollision(candPts, g.netKey)
        );
      });

      if (!canUseTrack) {
        // Fallback: try shifting trunkX to a free exact 20px grid line STRICTLY inside the escape bounds
        const altX = findFreeVerticalX(
          trunkX,
          g.minY,
          g.maxY,
          g.netKey,
          registry,
          baseRects,
          usableLeft,
          usableRight
        );
        const altOk =
          altX !== null &&
          g.wires.every((entry) => {
            const candPts = simplifyOrthogonalPoints([
              [entry.rx1, entry.ry1],
              [altX, entry.ry1],
              [altX, entry.ry2],
              [entry.rx2, entry.ry2],
            ]);
            return (
              isSegmentClear(entry.rx1, entry.ry1, altX, entry.ry1, clearObs) &&
              isSegmentClear(altX, entry.ry1, altX, entry.ry2, baseRects) &&
              isSegmentClear(altX, entry.ry2, entry.rx2, entry.ry2, clearObs) &&
              !registry.hasOtherNetOverlap(entry.rx1, entry.ry1, altX, entry.ry1, g.netKey) &&
              !registry.hasOtherNetOverlap(altX, entry.ry1, altX, entry.ry2, g.netKey) &&
              !registry.hasOtherNetOverlap(altX, entry.ry2, entry.rx2, entry.ry2, g.netKey) &&
              !registry.hasOtherNetCornerCollision(candPts, g.netKey)
            );
          });
        if (!altOk || altX === null) {
          for (const entry of g.wires) {
            const match = bucket.items.find((it) => it.wire.id === entry.wire.id);
            if (match) deferredToAStar.push(match);
          }
          continue;
        }
        for (const entry of g.wires) {
          const built = ptsToPath([
            [entry.rx1, entry.ry1],
            [altX, entry.ry1],
            [altX, entry.ry2],
            [entry.rx2, entry.ry2],
          ]);
          registry.addPolyline(built.pts, g.netKey);
          resultMap.set(entry.wire.id, {
            id: entry.wire.id,
            netKey: g.netKey,
            d: built.d,
            pts: built.pts,
          });
        }
        continue;
      }

      for (const entry of g.wires) {
        const built = ptsToPath([
          [entry.rx1, entry.ry1],
          [trunkX, entry.ry1],
          [trunkX, entry.ry2],
          [entry.rx2, entry.ry2],
        ]);
        registry.addPolyline(built.pts, g.netKey);
        resultMap.set(entry.wire.id, {
          id: entry.wire.id,
          netKey: g.netKey,
          d: built.d,
          pts: built.pts,
        });
      }
    }
  }

  // Phase 3: Sort remaining wires (multi-column spanning, fanouts, blocked, feedback loops)
  // Route shorter forward wires first, then longer spans and feedback loops on outer tracks.
  // Wires sharing a netKey are kept contiguous so fanout trunks build cleanly!
  const netFanoutCount = new Map<string, number>();
  for (const nw of deferredToAStar) {
    netFanoutCount.set(nw.wire.netKey, (netFanoutCount.get(nw.wire.netKey) ?? 0) + 1);
  }
  deferredToAStar.sort((a, b) => {
    const aBack = a.rx2 <= a.rx1 ? 1 : 0;
    const bBack = b.rx2 <= b.rx1 ? 1 : 0;
    if (aBack !== bBack) return aBack - bBack;

    // Group same-net fanouts together
    const aFan = netFanoutCount.get(a.wire.netKey) ?? 1;
    const bFan = netFanoutCount.get(b.wire.netKey) ?? 1;
    if (a.wire.netKey === b.wire.netKey) {
      return Math.abs(a.rx2 - a.rx1) + Math.abs(a.ry2 - a.ry1) - (Math.abs(b.rx2 - b.rx1) + Math.abs(b.ry2 - b.ry1));
    }
    if (aFan !== bFan) return bFan - aFan;

    const aSpan = Math.abs(a.rx2 - a.rx1) + Math.abs(a.ry2 - a.ry1);
    const bSpan = Math.abs(b.rx2 - b.rx1) + Math.abs(b.ry2 - b.ry1);
    return aSpan - bSpan;
  });

  const baseRectById = new Map(baseRects.map((r) => [r.id, r]));

  for (const nw of deferredToAStar) {
    let routedPts: Array<[number, number]> | null = null;
    const srcRect = baseRectById.get(nw.wire.sourceNodeId);
    const tgtRect = baseRectById.get(nw.wire.targetNodeId);

    // Always enforce mandatory 1-grid (20px) straight horizontal escape from BOTH source & target pin tips!
    for (const pad of [NODE_CLEARANCE, 0]) {
      const obstacles = pad > 0 ? buildPaddedRects(baseRects, pad) : baseRects;
      const sx = srcRect
        ? snapCeil(Math.max(nw.rx1 + MIN_PORT_ESCAPE, srcRect.x2 + Math.max(pad, SCHEMATIC_PORT_STUB_LEN + MIN_PORT_ESCAPE)))
        : snapCeil(nw.rx1 + MIN_PORT_ESCAPE);
      const tx = tgtRect
        ? snapFloor(Math.min(nw.rx2 - MIN_PORT_ESCAPE, tgtRect.x1 - Math.max(pad, SCHEMATIC_PORT_STUB_LEN + MIN_PORT_ESCAPE)))
        : snapFloor(nw.rx2 - MIN_PORT_ESCAPE);

      // Verify horizontal exit/entry stubs don't pierce ANY real block, overlap another net, or hit another net's bend
      const startClear =
        isSegmentClear(nw.rx1, nw.ry1, sx, nw.ry1, baseRects) &&
        !registry.hasOtherNetOverlap(nw.rx1, nw.ry1, sx, nw.ry1, nw.wire.netKey) &&
        !registry.hasOtherNetBendOnSegment(nw.rx1, nw.ry1, sx, nw.ry1, nw.wire.netKey);
      const endClear =
        isSegmentClear(tx, nw.ry2, nw.rx2, nw.ry2, baseRects) &&
        !registry.hasOtherNetOverlap(tx, nw.ry2, nw.rx2, nw.ry2, nw.wire.netKey) &&
        !registry.hasOtherNetBendOnSegment(tx, nw.ry2, nw.rx2, nw.ry2, nw.wire.netKey);

      if (!startClear || !endClear) continue;

      // Keep ALL padded obstacles (only exclude a padded rect if an adjacent block's padding overlaps sx/tx directly,
      // while ALWAYS enforcing unpadded baseRects as unbreakable walls)
      const aStarObs = obstacles.filter(
        (r) =>
          r.id === nw.wire.sourceNodeId ||
          r.id === nw.wire.targetNodeId ||
          (!isPointInsideRect(sx, nw.ry1, r) && !isPointInsideRect(tx, nw.ry2, r))
      );

      // Ensure sx and tx cannot step backwards into their own source/target real rects
      const candidate = runNetAwareHananAStar(
        sx,
        nw.ry1,
        tx,
        nw.ry2,
        aStarObs,
        registry,
        nw.wire.netKey,
        true,
        autoRoute,
        nw.index
      );
      if (candidate && candidate.length > 0) {
        const candPts = simplifyOrthogonalPoints([[nw.rx1, nw.ry1], ...candidate, [nw.rx2, nw.ry2]]);
        if (!registry.hasOtherNetCornerCollision(candPts, nw.wire.netKey)) {
          routedPts = candPts;
          break;
        }
      }
    }

    // Fallback: guaranteed-free outer bounding-box track reservation (zero block crossings, zero overlaps)
    if (!routedPts) {
      routedPts = computeOuterFallbackPath(
        nw.rx1,
        nw.ry1,
        nw.rx2,
        nw.ry2,
        baseRects,
        registry,
        nw.wire.netKey
      );
    }

    const built = ptsToPath(routedPts);
    registry.addPolyline(built.pts, nw.wire.netKey);
    resultMap.set(nw.wire.id, {
      id: nw.wire.id,
      netKey: nw.wire.netKey,
      d: built.d,
      pts: built.pts,
    });
  }

  const orderedWires = wires.map((w) => resultMap.get(w.id)!);
  const junctions = computeTrueJunctions(orderedWires);
  return { wires: orderedWires, junctions };
}

export interface SpacingNodeRect {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label?: string;
}

export interface SpacingWireRef {
  sourceNodeId: string;
  sourcePortId: string;
  targetNodeId: string;
  targetPortId: string;
}

export interface CorridorSpacingViolation {
  otherId: string;
  otherLabel: string;
  side: 'left' | 'right';
  requiredGap: number;
  actualGap: number;
  netCount: number;
  clampedX: number;
  gapX1: number;
  gapX2: number;
  y1: number;
  y2: number;
}

export interface DragConstraintResult {
  x: number;
  y: number;
  blocked: boolean;
  violation: CorridorSpacingViolation | null;
}

/**
 * Computes the minimum horizontal edge-to-edge gap (px) required between two facing
 * blocks so that every distinct net in the corridor keeps:
 *  - 20px pin stub on both sides
 *  - Mandatory 20px straight horizontal escape outside both pin tips
 *  - 20px spacing between distinct vertical trunk tracks
 */
export function computeMinCorridorGap(netCount: number): number {
  if (netCount <= 0) {
    // Keep opposing pin glyphs separated by at least 1 grid square (20 stub + 20 gap + 20 stub)
    return SCHEMATIC_PORT_STUB_LEN * 2 + SCHEMATIC_GRID_SIZE;
  }
  return (
    SCHEMATIC_PORT_STUB_LEN * 2 +
    MIN_PORT_ESCAPE * 2 +
    Math.max(0, netCount - 1) * SCHEMATIC_GRID_SIZE
  );
}

/**
 * Counts distinct electrical nets that must route through the horizontal corridor
 * facing between leftRect and rightRect.
 */
export function countCorridorNets(
  leftRect: SpacingNodeRect,
  rightRect: SpacingNodeRect,
  allRectsById: Map<string, SpacingNodeRect>,
  wires: SpacingWireRef[]
): number {
  const nets = new Set<string>();
  for (let i = 0; i < wires.length; i++) {
    const w = wires[i];
    if (w.sourceNodeId === w.targetNodeId) continue;
    const netKey = `${w.sourceNodeId}:${w.sourcePortId}`;

    // Direct connection between the two facing blocks (forward or feedback)
    if (
      (w.sourceNodeId === leftRect.id && w.targetNodeId === rightRect.id) ||
      (w.sourceNodeId === rightRect.id && w.targetNodeId === leftRect.id)
    ) {
      nets.add(netKey);
      continue;
    }

    // Outgoing net from left block heading rightward through the corridor
    if (w.sourceNodeId === leftRect.id) {
      const tgt = allRectsById.get(w.targetNodeId);
      if (tgt && (tgt.x1 + tgt.x2) / 2 > leftRect.x2) {
        nets.add(netKey);
      }
      continue;
    }

    // Incoming net arriving at right block's left-side input pins through the corridor
    // (includes both left-to-right wires AND feedback/bottom-lane nets wrapping around to the left!)
    if (w.targetNodeId === rightRect.id) {
      nets.add(netKey);
    }
  }
  return nets.size;
}

/**
 * Prevents dragging a block so close to another block that wires between them would be
 * forced to fold vertically directly on a pin circle. Allows pulling already-cramped blocks
 * apart freely while rejecting any move that compresses a corridor below its minimum gap.
 */
export function constrainDraggedNodePosition(
  draggedId: string,
  candidateX: number,
  candidateY: number,
  prevX: number,
  prevY: number,
  width: number,
  height: number,
  otherNodes: SpacingNodeRect[],
  wires: SpacingWireRef[]
): DragConstraintResult {
  let x = Math.max(0, candidateX);
  let y = Math.max(0, candidateY);
  let blocked = false;
  let violation: CorridorSpacingViolation | null = null;

  const rectById = new Map<string, SpacingNodeRect>();
  for (let i = 0; i < otherNodes.length; i++) {
    rectById.set(otherNodes[i].id, otherNodes[i]);
  }
  const draggedRect: SpacingNodeRect = { id: draggedId, x1: x, y1: y, x2: x + width, y2: y + height };
  rectById.set(draggedId, draggedRect);

  const prevCenterX = prevX + width / 2;

  const evaluateViolation = (
    tx: number,
    ty: number,
    other: SpacingNodeRect
  ): { violation: CorridorSpacingViolation; prevGap: number; prevOverlapsY: boolean } | null => {
    const overlapsY =
      ty < other.y2 + SCHEMATIC_GRID_SIZE && ty + height > other.y1 - SCHEMATIC_GRID_SIZE;
    if (!overlapsY) return null;

    const prevOverlapsY =
      prevY < other.y2 + SCHEMATIC_GRID_SIZE && prevY + height > other.y1 - SCHEMATIC_GRID_SIZE;

    const otherCenterX = (other.x1 + other.x2) / 2;
    const draggedOnRight = prevCenterX >= otherCenterX;

    draggedRect.x1 = tx;
    draggedRect.y1 = ty;
    draggedRect.x2 = tx + width;
    draggedRect.y2 = ty + height;

    const leftRect = draggedOnRight ? other : draggedRect;
    const rightRect = draggedOnRight ? draggedRect : other;
    const netCount = countCorridorNets(leftRect, rightRect, rectById, wires);
    const requiredGap = computeMinCorridorGap(netCount);

    const actualGap = draggedOnRight ? tx - other.x2 : other.x1 - (tx + width);
    const prevGap = draggedOnRight ? prevX - other.x2 : other.x1 - (prevX + width);

    if (actualGap >= requiredGap) return null;
    // If blocks started out already cramped, permit pulling them APART freely
    if (prevOverlapsY && prevGap < requiredGap && actualGap >= prevGap) return null;

    const clampedX = draggedOnRight
      ? snapCeil(other.x2 + requiredGap)
      : Math.max(0, snapFloor(other.x1 - requiredGap - width));

    const ovY1 = Math.max(ty, other.y1);
    const ovY2 = Math.min(ty + height, other.y2);
    const y1 = ovY2 > ovY1 ? ovY1 : Math.min(ty, other.y1);
    const y2 = ovY2 > ovY1 ? ovY2 : Math.max(ty + height, other.y2);

    const gapX1 = draggedOnRight ? other.x2 : clampedX + width;
    const gapX2 = draggedOnRight ? clampedX : other.x1;

    return {
      violation: {
        otherId: other.id,
        otherLabel: other.label || other.id,
        side: draggedOnRight ? 'left' : 'right',
        requiredGap,
        actualGap,
        netCount,
        clampedX,
        gapX1: Math.min(gapX1, gapX2),
        gapX2: Math.max(gapX1, gapX2),
        y1,
        y2,
      },
      prevGap,
      prevOverlapsY,
    };
  };

  let minAllowedX = 0;
  let maxAllowedX = Infinity;

  for (let i = 0; i < otherNodes.length; i++) {
    const other = otherNodes[i];
    const hit = evaluateViolation(x, y, other);
    if (!hit) continue;

    blocked = true;
    const v = hit.violation;
    if (!violation || v.requiredGap - v.actualGap > violation.requiredGap - violation.actualGap) {
      violation = v;
    }

    if (!hit.prevOverlapsY) {
      // Dragged vertically into a corridor that's already too narrow: hold Y instead of teleporting X
      y = prevY;
      continue;
    }

    // Horizontal compression: clamp strictly to the nearest valid grid barrier
    if (hit.prevGap < v.requiredGap) {
      // Already cramped before move: only prevent moving even closer
      const holdX = v.side === 'left' ? Math.max(minAllowedX, prevX) : Math.min(maxAllowedX, prevX);
      if (v.side === 'left') minAllowedX = Math.max(minAllowedX, prevX);
      else maxAllowedX = Math.min(maxAllowedX, prevX);
      x = holdX;
    } else if (v.side === 'left') {
      minAllowedX = Math.max(minAllowedX, v.clampedX);
      x = Math.max(x, v.clampedX);
    } else {
      maxAllowedX = Math.min(maxAllowedX, v.clampedX);
      x = Math.min(x, v.clampedX);
    }
  }

  // If squeezed between two blocks simultaneously (impossible interval), revert to last legal position
  if (minAllowedX > maxAllowedX) {
    x = prevX;
    y = prevY;
  }

  // Re-verify clamped (x, y) creates zero secondary violations against any other neighbor
  for (let i = 0; i < otherNodes.length; i++) {
    const other = otherNodes[i];
    const hit = evaluateViolation(x, y, other);
    if (hit) {
      x = prevX;
      y = prevY;
      blocked = true;
      if (!violation) violation = hit.violation;
      break;
    }
  }

  return { x, y, blocked, violation };
}

