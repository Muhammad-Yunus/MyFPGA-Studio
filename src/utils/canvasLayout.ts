import { CanvasNode, CanvasWire } from '../types/fpga';

const CONNECTOR_SOURCE_PRIORITY = new Set([
  'board_colorlight_5a75e',
  'j19_inputs',
  'ice_input_pin',
  'ice_constant',
]);

export function computeCompactTidyLayout(
  nodes: CanvasNode[],
  wires: CanvasWire[],
  getNodeHeightFn: (node: CanvasNode) => number,
  nodeWidth = 296
): CanvasNode[] {
  if (nodes.length === 0) return nodes;

  const nodeMap = new Map<string, CanvasNode>();
  nodes.forEach((n) => nodeMap.set(n.id, n));

  const outEdges = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  nodes.forEach((n) => {
    outEdges.set(n.id, []);
    inDegree.set(n.id, 0);
  });

  for (const w of wires) {
    if (w.sourceNodeId === w.targetNodeId) continue;
    if (!nodeMap.has(w.sourceNodeId) || !nodeMap.has(w.targetNodeId)) continue;
    outEdges.get(w.sourceNodeId)!.push(w.targetNodeId);
    inDegree.set(w.targetNodeId, (inDegree.get(w.targetNodeId) || 0) + 1);
  }

  // 1. Cycle-safe DFS back-edge detection starting from external/root sources left-to-right
  const startOrder = [...nodes].sort((a, b) => {
    const aIn = inDegree.get(a.id) || 0;
    const bIn = inDegree.get(b.id) || 0;
    if ((aIn === 0) !== (bIn === 0)) return aIn === 0 ? -1 : 1;
    const aConn = CONNECTOR_SOURCE_PRIORITY.has(a.blockId) ? 0 : 1;
    const bConn = CONNECTOR_SOURCE_PRIORITY.has(b.blockId) ? 0 : 1;
    if (aConn !== bConn) return aConn - bConn;
    if (a.x !== b.x) return a.x - b.x;
    return a.y - b.y;
  });

  const visitState = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done
  nodes.forEach((n) => visitState.set(n.id, 0));

  const dagEdges: Array<{ source: string; target: string }> = [];

  const dfs = (u: string) => {
    visitState.set(u, 1);
    const targets = outEdges.get(u) || [];
    for (const v of targets) {
      const st = visitState.get(v);
      if (st === 1) {
        // Back-edge in feedback loop (e.g. RAM dout -> controller or slave -> bus master): break cycle
        continue;
      }
      dagEdges.push({ source: u, target: v });
      if (st === 0) {
        dfs(v);
      }
    }
    visitState.set(u, 2);
  };

  for (const n of startOrder) {
    if (visitState.get(n.id) === 0) {
      dfs(n.id);
    }
  }

  // Deduplicate forward DAG edges
  const uniqueDagEdges: Array<{ source: string; target: string }> = [];
  const edgeSeen = new Set<string>();
  for (const e of dagEdges) {
    const key = `${e.source}->${e.target}`;
    if (!edgeSeen.has(key)) {
      edgeSeen.add(key);
      uniqueDagEdges.push(e);
    }
  }

  // 2. Longest-path rank assignment strictly on acyclic dagEdges
  const rank = new Map<string, number>();
  nodes.forEach((n) => rank.set(n.id, 0));

  for (let pass = 0; pass < nodes.length; pass++) {
    let changed = false;
    for (const e of uniqueDagEdges) {
      const sr = rank.get(e.source) ?? 0;
      const tr = rank.get(e.target) ?? 0;
      if (tr < sr + 1) {
        rank.set(e.target, sr + 1);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // 3. Gently compact isolated leaf sources closer to their first consumer (avoiding unnecessary multi-column spans),
  // while keeping primary board clock/reset blocks anchored at column 0
  const dagOut = new Map<string, string[]>();
  const dagIn = new Map<string, string[]>();
  nodes.forEach((n) => {
    dagOut.set(n.id, []);
    dagIn.set(n.id, []);
  });
  for (const e of uniqueDagEdges) {
    dagOut.get(e.source)!.push(e.target);
    dagIn.get(e.target)!.push(e.source);
  }

  for (const n of nodes) {
    if (n.blockId === 'board_colorlight_5a75e') continue;
    const ins = dagIn.get(n.id) || [];
    const outs = dagOut.get(n.id) || [];
    if (ins.length === 0 && outs.length > 0) {
      const minChildRank = Math.min(...outs.map((t) => rank.get(t) ?? 1));
      if (minChildRank > 1) {
        rank.set(n.id, minChildRank - 1);
      }
    }
  }

  // 4. Dense rank normalization: guarantee zero empty columns (0, 1, 2, ...)
  const distinctRanks = Array.from(new Set(nodes.map((n) => rank.get(n.id) ?? 0))).sort((a, b) => a - b);
  const denseRankMap = new Map<number, number>();
  distinctRanks.forEach((r, idx) => denseRankMap.set(r, idx));

  const columns = new Map<number, CanvasNode[]>();
  for (const n of nodes) {
    const dr = denseRankMap.get(rank.get(n.id) ?? 0) ?? 0;
    const arr = columns.get(dr) || [];
    arr.push(n);
    columns.set(dr, arr);
  }

  // 5. Assign compact coordinates with barycenter vertical ordering to minimize edge crossings
  const sortedColIndices = Array.from(columns.keys()).sort((a, b) => a - b);
  const placedCenterY = new Map<string, number>();
  const colStep = Math.round((nodeWidth + 84) / 20) * 20; // 380px exact (84px clear wire corridor)
  const rowGap = 36;
  const resultMap = new Map<string, CanvasNode>();

  for (const colIdx of sortedColIndices) {
    const colNodes = columns.get(colIdx) || [];
    colNodes.sort((a, b) => {
      const getBary = (node: CanvasNode) => {
        const linkedY: number[] = [];
        for (const w of wires) {
          if (w.targetNodeId === node.id && placedCenterY.has(w.sourceNodeId)) {
            linkedY.push(placedCenterY.get(w.sourceNodeId)!);
          } else if (w.sourceNodeId === node.id && placedCenterY.has(w.targetNodeId)) {
            linkedY.push(placedCenterY.get(w.targetNodeId)!);
          }
        }
        if (linkedY.length === 0) return node.y;
        return linkedY.reduce((acc, v) => acc + v, 0) / linkedY.length;
      };
      const ba = getBary(a);
      const bb = getBary(b);
      if (Math.abs(ba - bb) > 1) return ba - bb;
      return a.y - b.y;
    });

    let curY = 40;
    for (const n of colNodes) {
      const h = getNodeHeightFn(n);
      const snappedX = Math.round((40 + colIdx * colStep) / 20) * 20;
      const snappedY = Math.round(curY / 20) * 20;
      placedCenterY.set(n.id, snappedY + h / 2);
      resultMap.set(n.id, { ...n, x: snappedX, y: snappedY });
      curY = snappedY + h + rowGap;
    }
  }

  return nodes.map((n) => resultMap.get(n.id) || n);
}
