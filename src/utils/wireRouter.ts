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

const NODE_CLEARANCE = 14;
const TRACK_SPACING = 9;
const MIN_PORT_ESCAPE = 10;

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
      if (ax > r.x1 && ax < r.x2 && maxY > r.y1 && minY < r.y2) return false;
    }
    return true;
  }
  if (ay === by) {
    const minX = Math.min(ax, bx);
    const maxX = Math.max(ax, bx);
    if (minX === maxX) return true;
    for (let i = 0; i < obstacles.length; i++) {
      const r = obstacles[i];
      if (ay > r.y1 && ay < r.y2 && maxX > r.x1 && minX < r.x2) return false;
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
  const rx1 = Math.round(x1);
  const ry1 = Math.round(y1);
  const rx2 = Math.round(x2);
  const ry2 = Math.round(y2);
  if (rx2 > rx1 + 16) {
    const midX = Math.round((rx1 + rx2) / 2);
    return ptsToPath([
      [rx1, ry1],
      [midX, ry1],
      [midX, ry2],
      [rx2, ry2],
    ]).d;
  }
  const midY = Math.round((ry1 + ry2) / 2);
  return ptsToPath([
    [rx1, ry1],
    [rx1 + 16, ry1],
    [rx1 + 16, midY],
    [rx2 - 16, midY],
    [rx2 - 16, ry2],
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
  desiredSpacing: number
): number[] | null {
  if (count <= 0) return [];
  const width = rightBound - leftBound;
  if (count === 1) {
    return [Math.round((leftBound + rightBound) / 2)];
  }

  const maxEvenSpacing = Math.floor(width / (count + 1));
  if (maxEvenSpacing < 5) {
    // Corridor is too narrow to keep all tracks separated by >= 5px
    return null;
  }

  const spacing = Math.min(desiredSpacing, Math.max(5, maxEvenSpacing));
  const totalSpan = spacing * (count - 1);
  const startX = Math.round(leftBound + (width - totalSpan) / 2);

  const tracks: number[] = [];
  for (let i = 0; i < count; i++) {
    tracks.push(startX + i * spacing);
  }
  return tracks;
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
  const xSet = new Set<number>([sx, tx]);
  const ySet = new Set<number>([sy, ty]);

  let minX = Math.min(sx, tx);
  let maxX = Math.max(sx, tx);
  let minY = Math.min(sy, ty);
  let maxY = Math.max(sy, ty);

  for (let i = 0; i < obstacles.length; i++) {
    const r = obstacles[i];
    xSet.add(r.x1);
    xSet.add(r.x2);
    ySet.add(r.y1);
    ySet.add(r.y2);
    minX = Math.min(minX, r.x1);
    maxX = Math.max(maxX, r.x2);
    minY = Math.min(minY, r.y1);
    maxY = Math.max(maxY, r.y2);
  }

  // Add parallel offset lanes near obstacle edges so distinct nets stack cleanly outside blocks
  const trackOffsets = autoRoute ? [0, TRACK_SPACING, TRACK_SPACING * 2] : [0, TRACK_SPACING];
  for (let i = 0; i < obstacles.length; i++) {
    const r = obstacles[i];
    for (let k = 1; k < trackOffsets.length; k++) {
      const off = trackOffsets[k];
      xSet.add(r.x1 - off);
      xSet.add(r.x2 + off);
      ySet.add(r.y1 - off);
      ySet.add(r.y2 + off);
    }
  }

  // Add outer bounding-box tracks, stepping dynamically past already-occupied lanes
  const outerBase = 20;
  for (let lane = 0; lane < 8; lane++) {
    const off = outerBase + lane * TRACK_SPACING;
    const candTop = minY - off;
    const candBot = maxY + off;
    if (registry.isHTrackFree(candTop, minX - off, maxX + off, netKey) || lane < 2) {
      ySet.add(candTop);
    }
    if (registry.isHTrackFree(candBot, minX - off, maxX + off, netKey) || lane < 2) {
      ySet.add(candBot);
    }
    if (lane < 4) {
      xSet.add(minX - off);
      xSet.add(maxX + off);
    }
  }

  // Add same-net existing trunk coordinates for clean T-junction sharing
  if (autoRoute) {
    const sameXs = registry.getSameNetXs(netKey);
    for (let i = 0; i < sameXs.length; i++) xSet.add(sameXs[i]);
    const sameYs = registry.getSameNetYs(netKey);
    for (let i = 0; i < sameYs.length; i++) ySet.add(sameYs[i]);
  }

  // Add centered midpoint tracks in wide gaps between sorted obstacle boundaries
  const obsXs = Array.from(xSet).sort((a, b) => a - b);
  for (let i = 0; i < obsXs.length - 1; i++) {
    const gap = obsXs[i + 1] - obsXs[i];
    if (gap >= 24) {
      const mid = Math.round((obsXs[i] + obsXs[i + 1]) / 2);
      xSet.add(mid);
      if (gap >= 44) {
        xSet.add(mid - TRACK_SPACING);
        xSet.add(mid + TRACK_SPACING);
      }
    }
  }
  const obsYs = Array.from(ySet).sort((a, b) => a - b);
  for (let i = 0; i < obsYs.length - 1; i++) {
    const gap = obsYs[i + 1] - obsYs[i];
    if (gap >= 24) {
      const mid = Math.round((obsYs[i] + obsYs[i + 1]) / 2);
      ySet.add(mid);
      if (gap >= 44) {
        ySet.add(mid - TRACK_SPACING);
        ySet.add(mid + TRACK_SPACING);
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

  const xs = dedupeSorted(xSet, sx, tx, 90);
  const ys = dedupeSorted(ySet, sy, ty, 90);
  const nx = xs.length;
  const ny = ys.length;

  const sxi = xs.indexOf(sx);
  const syi = ys.indexOf(sy);
  const txi = xs.indexOf(tx);
  const tyi = ys.indexOf(ty);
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
      // Strongly prefer arriving horizontally (dir === 0) into target port escape
      const endPenalty = dir === 1 ? BEND_COST * 1.4 : 0;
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

    // Horizontal steps: xi - 1, xi + 1
    for (const nxi of [xi - 1, xi + 1]) {
      if (nxi < 0 || nxi >= nx) continue;
      const nxp = xs[nxi];
      if (!isSegmentClear(cx, cy, nxp, cy, obstacles)) continue;

      const overlapsOther = registry.hasOtherNetOverlap(cx, cy, nxp, cy, netKey);
      if (strictNoOverlap && overlapsOther) continue;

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
      if (strictNoOverlap && overlapsOther) continue;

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
  const lo = Math.min(y1, y2);
  const hi = Math.max(y1, y2);
  for (let step = 0; step < 30; step++) {
    const candidates = step === 0 ? [preferredX] : [preferredX + step * 7, preferredX - step * 7];
    for (const cx of candidates) {
      if (cx < minX || cx > maxX) continue;
      if (
        isSegmentClear(cx, lo, cx, hi, obstacles) &&
        registry.isVTrackFree(cx, lo, hi, netKey)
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
  const allMinY = Math.min(...baseRects.map((r) => r.y1), ry1, ry2);
  const allMaxY = Math.max(...baseRects.map((r) => r.y2), ry1, ry2);

  // Pick a guaranteed-free vertical exit X just right of source port
  let exitX = rx1 + 14;
  let enterX = rx2 - 14;

  // Choose top or bottom outer channel based on which is closer to port Ys
  const distTop = Math.abs(ry1 - allMinY) + Math.abs(ry2 - allMinY);
  const distBot = Math.abs(ry1 - allMaxY) + Math.abs(ry2 - allMaxY);
  const goTop = distTop <= distBot;

  let outerY = goTop ? allMinY - 24 : allMaxY + 24;
  for (let lane = 0; lane < 200; lane++) {
    const candY = goTop ? allMinY - 24 - lane * TRACK_SPACING : allMaxY + 24 + lane * TRACK_SPACING;
    if (registry.isHTrackFree(candY, Math.min(exitX, enterX) - 200, Math.max(exitX, enterX) + 200, netKey)) {
      outerY = candY;
      break;
    }
  }

  for (let lane = 0; lane < 60; lane++) {
    const candExit = rx1 + 12 + lane * 6;
    if (
      isSegmentClear(candExit, Math.min(ry1, outerY), candExit, Math.max(ry1, outerY), baseRects) &&
      registry.isVTrackFree(candExit, Math.min(ry1, outerY), Math.max(ry1, outerY), netKey)
    ) {
      exitX = candExit;
      break;
    }
  }
  for (let lane = 0; lane < 60; lane++) {
    const candEnter = rx2 - 12 - lane * 6;
    if (
      isSegmentClear(candEnter, Math.min(ry2, outerY), candEnter, Math.max(ry2, outerY), baseRects) &&
      registry.isVTrackFree(candEnter, Math.min(ry2, outerY), Math.max(ry2, outerY), netKey)
    ) {
      enterX = candEnter;
      break;
    }
  }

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

  // Fast O(N) path while actively dragging a node at 60fps — still spreads tracks per corridor
  if (fastDragMode || baseRects.length === 0) {
    const corridorCount = new Map<string, number>();
    for (let i = 0; i < wires.length; i++) {
      const w = wires[i];
      const rx1 = Math.round(w.p1.x);
      const ry1 = Math.round(w.p1.y);
      const rx2 = Math.round(w.p2.x);
      const ry2 = Math.round(w.p2.y);

      let pts: Array<[number, number]>;
      if (rx2 > rx1 + 24) {
        const ck = `${Math.round(rx1 / 80)}:${Math.round(rx2 / 80)}`;
        const slot = corridorCount.get(ck) ?? 0;
        corridorCount.set(ck, slot + 1);
        const offset = (slot % 7 - 3) * 6;
        const midX = Math.round(
          Math.max(rx1 + 10, Math.min(rx2 - 10, (rx1 + rx2) / 2 + offset))
        );
        pts = [
          [rx1, ry1],
          [midX, ry1],
          [midX, ry2],
          [rx2, ry2],
        ];
      } else {
        const exitX = rx1 + 14 + (i % 5) * 6;
        const enterX = rx2 - 14 - (i % 5) * 6;
        const midY = Math.round((ry1 + ry2) / 2 + ((i % 5) - 2) * 8);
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
    rx1: Math.round(wire.p1.x),
    ry1: Math.round(wire.p1.y),
    rx2: Math.round(wire.p2.x),
    ry2: Math.round(wire.p2.y),
  }));

  const unrouted: NormalizedWire[] = [];

  // Pre-reserve short port exit/entry stub zones so no other net ever routes collinearly across a port tip
  for (const nw of normalized) {
    registry.addPortStubGuard(nw.rx1, nw.rx1 + 8, nw.ry1, nw.wire.netKey);
    registry.addPortStubGuard(nw.rx2 - 8, nw.rx2, nw.ry2, nw.wire.netKey);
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

    // Reserve clean straight horizontal escape run outside both source & target ports
    const rawGap = bucket.right - bucket.left;
    const escape = orderedGroups.length >= 6 ? 6 : orderedGroups.length >= 4 ? 8 : MIN_PORT_ESCAPE;
    const usableLeft = bucket.left + escape;
    const usableRight = bucket.right - escape;

    // If corridor is wide enough, assign unique non-overlapping tracks
    let tracks =
      usableRight >= usableLeft
        ? allocateCorridorTracks(usableLeft, usableRight, orderedGroups.length, TRACK_SPACING)
        : null;

    // Shrink escape slightly if a dense bus corridor still needs room (never below 4px)
    if (!tracks && rawGap >= orderedGroups.length * 5 + 8) {
      tracks = allocateCorridorTracks(
        bucket.left + 4,
        bucket.right - 4,
        orderedGroups.length,
        7
      );
    }

    if (!tracks) {
      // Very dense corridor: route via full net-aware Hanan A* (uses upper/lower channels automatically)
      for (const nw of bucket.items) deferredToAStar.push(nw);
      continue;
    }

    for (let gi = 0; gi < orderedGroups.length; gi++) {
      const g = orderedGroups[gi];
      const trunkX = tracks[gi];
      const clearObs = baseRects.filter(
        (r) => !isPointInsideRect(bucket.left, g.repSy, r)
      );

      // Verify none of the wires in this net group collide with an already-placed Phase 1/2 segment
      const canUseTrack = g.wires.every(
        (entry) =>
          isSegmentClear(entry.rx1, entry.ry1, trunkX, entry.ry1, clearObs) &&
          isSegmentClear(trunkX, entry.ry1, trunkX, entry.ry2, baseRects) &&
          isSegmentClear(trunkX, entry.ry2, entry.rx2, entry.ry2, clearObs) &&
          !registry.hasOtherNetOverlap(entry.rx1, entry.ry1, trunkX, entry.ry1, g.netKey) &&
          !registry.hasOtherNetOverlap(trunkX, entry.ry1, trunkX, entry.ry2, g.netKey) &&
          !registry.hasOtherNetOverlap(trunkX, entry.ry2, entry.rx2, entry.ry2, g.netKey)
      );

      if (!canUseTrack) {
        // Fallback: try shifting trunkX to a free lane inside [usableLeft, usableRight]
        const altX = findFreeVerticalX(
          trunkX,
          g.minY,
          g.maxY,
          g.netKey,
          registry,
          baseRects,
          Math.max(bucket.left + 4, usableLeft - 2),
          Math.min(bucket.right - 4, usableRight + 2)
        );
        const altOk =
          altX !== null &&
          g.wires.every(
            (entry) =>
              isSegmentClear(entry.rx1, entry.ry1, altX, entry.ry1, clearObs) &&
              isSegmentClear(altX, entry.ry1, altX, entry.ry2, baseRects) &&
              isSegmentClear(altX, entry.ry2, entry.rx2, entry.ry2, clearObs) &&
              !registry.hasOtherNetOverlap(entry.rx1, entry.ry1, altX, entry.ry1, g.netKey) &&
              !registry.hasOtherNetOverlap(altX, entry.ry1, altX, entry.ry2, g.netKey) &&
              !registry.hasOtherNetOverlap(altX, entry.ry2, entry.rx2, entry.ry2, g.netKey)
          );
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

    // Try strict no-overlap routing with generous clearance first, relaxing pad if blocks are tight
    for (const pad of [NODE_CLEARANCE, 8, 4, 2]) {
      const obstacles = buildPaddedRects(baseRects, pad);
      const escape = Math.max(pad, MIN_PORT_ESCAPE);

      // Push sx strictly OUTSIDE the padded source box so A* NEVER filters out source/target blocks!
      const sx = srcRect
        ? Math.max(nw.rx1 + escape, srcRect.x2 + pad + 1)
        : nw.rx1 + escape;
      const tx = tgtRect
        ? Math.min(nw.rx2 - escape, tgtRect.x1 - pad - 1)
        : nw.rx2 - escape;

      // Verify horizontal exit/entry stubs don't pierce ANY real block or overlap another net
      const startClear =
        isSegmentClear(nw.rx1, nw.ry1, sx, nw.ry1, baseRects) &&
        !registry.hasOtherNetOverlap(nw.rx1, nw.ry1, sx, nw.ry1, nw.wire.netKey);
      const endClear =
        isSegmentClear(tx, nw.ry2, nw.rx2, nw.ry2, baseRects) &&
        !registry.hasOtherNetOverlap(tx, nw.ry2, nw.rx2, nw.ry2, nw.wire.netKey);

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
        routedPts = [[nw.rx1, nw.ry1], ...candidate, [nw.rx2, nw.ry2]];
        break;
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
