import { CanvasNode, CanvasWire } from '../types/fpga';

const CONNECTOR_SOURCE_PRIORITY = new Set([
  'board_colorlight_5a75e',
  'j19_inputs',
  'ice_input_pin',
  'ice_constant',
]);

const GLOBAL_FANOUT_PORT_REGEX = /^(clk|clock|clk_in|clk_25m|clk_50m|rst|rst_n|reset|resetn|load|tic|en|ce)$/i;

function isControlFanoutEdge(wire: CanvasWire, sourceOutDegree: Map<string, number>): boolean {
  const outDeg = sourceOutDegree.get(wire.sourceNodeId) || 0;
  if (outDeg >= 3 && GLOBAL_FANOUT_PORT_REGEX.test(wire.targetPortId)) {
    return true;
  }
  if (outDeg >= 4 && GLOBAL_FANOUT_PORT_REGEX.test(wire.sourcePortId)) {
    return true;
  }
  return false;
}

function compareNatural(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

export function computeCompactTidyLayout(
  nodes: CanvasNode[],
  wires: CanvasWire[],
  getNodeHeightFn: (node: CanvasNode) => number,
  nodeWidth = 296
): CanvasNode[] {
  if (nodes.length === 0) return nodes;

  const nodeMap = new Map<string, CanvasNode>();
  nodes.forEach((n) => nodeMap.set(n.id, n));

  const sourceOutDegree = new Map<string, number>();
  const validWires: CanvasWire[] = [];
  for (const w of wires) {
    if (w.sourceNodeId === w.targetNodeId) continue;
    if (!nodeMap.has(w.sourceNodeId) || !nodeMap.has(w.targetNodeId)) continue;
    validWires.push(w);
    sourceOutDegree.set(w.sourceNodeId, (sourceOutDegree.get(w.sourceNodeId) || 0) + 1);
  }

  // Separate primary dataflow edges from global clock/reset/load fanouts so DFS enters
  // sequential rings/chains at their natural head instead of jumping into the middle via clk fanout.
  const outDataEdges = new Map<string, CanvasWire[]>();
  const outCtrlEdges = new Map<string, CanvasWire[]>();
  const inDegree = new Map<string, number>();
  const dataInDegree = new Map<string, number>();
  nodes.forEach((n) => {
    outDataEdges.set(n.id, []);
    outCtrlEdges.set(n.id, []);
    inDegree.set(n.id, 0);
    dataInDegree.set(n.id, 0);
  });

  for (const w of validWires) {
    inDegree.set(w.targetNodeId, (inDegree.get(w.targetNodeId) || 0) + 1);
    if (isControlFanoutEdge(w, sourceOutDegree)) {
      outCtrlEdges.get(w.sourceNodeId)!.push(w);
    } else {
      outDataEdges.get(w.sourceNodeId)!.push(w);
      dataInDegree.set(w.targetNodeId, (dataInDegree.get(w.targetNodeId) || 0) + 1);
    }
  }

  // Sort outgoing edges to preserve forward spatial flow (x >= source.x first, then natural name/id order).
  const sortOutgoing = (srcId: string, list: CanvasWire[]) => {
    const src = nodeMap.get(srcId)!;
    list.sort((wa, wb) => {
      const a = nodeMap.get(wa.targetNodeId)!;
      const b = nodeMap.get(wb.targetNodeId)!;
      const aForward = a.x >= src.x ? 0 : 1;
      const bForward = b.x >= src.x ? 0 : 1;
      if (aForward !== bForward) return aForward - bForward;
      if (Math.abs(a.x - b.x) > 10) return a.x - b.x;
      if (Math.abs(a.y - b.y) > 10) return a.y - b.y;
      return compareNatural(a.instanceName || a.id, b.instanceName || b.id);
    });
  };
  for (const n of nodes) {
    sortOutgoing(n.id, outDataEdges.get(n.id)!);
    sortOutgoing(n.id, outCtrlEdges.get(n.id)!);
  }

  // 1. Cycle-safe DFS back-edge detection:
  //    Pass 1 traverses pure dataflow edges from true sources (or leftmost/earliest ring heads),
  //    preventing clock fanouts from breaking a shift-register/DFF ring in the wrong place.
  const startOrder = [...nodes].sort((a, b) => {
    const aIn = inDegree.get(a.id) || 0;
    const bIn = inDegree.get(b.id) || 0;
    if ((aIn === 0) !== (bIn === 0)) return aIn === 0 ? -1 : 1;
    const aDataIn = dataInDegree.get(a.id) || 0;
    const bDataIn = dataInDegree.get(b.id) || 0;
    if ((aDataIn === 0) !== (bDataIn === 0)) return aDataIn === 0 ? -1 : 1;
    const aConn = CONNECTOR_SOURCE_PRIORITY.has(a.blockId) ? 0 : 1;
    const bConn = CONNECTOR_SOURCE_PRIORITY.has(b.blockId) ? 0 : 1;
    if (aConn !== bConn) return aConn - bConn;
    if (Math.abs(a.x - b.x) > 10) return a.x - b.x;
    return compareNatural(a.instanceName || a.id, b.instanceName || b.id);
  });

  // For pure-cycle nodes (every node in the ring has dataInDegree >= 1), prioritize starting
  // at nodes that have a right-to-left incoming feedback edge (e.g. dff_verilog receiving NOT.q).
  const hasIncomingBackEdge = new Set<string>();
  for (const w of validWires) {
    const src = nodeMap.get(w.sourceNodeId)!;
    const tgt = nodeMap.get(w.targetNodeId)!;
    if (src.x > tgt.x + 20 && !isControlFanoutEdge(w, sourceOutDegree)) {
      hasIncomingBackEdge.add(w.targetNodeId);
    }
  }

  const visitState = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done
  nodes.forEach((n) => visitState.set(n.id, 0));
  const dagEdges: Array<{ source: string; target: string }> = [];

  const dfsData = (u: string) => {
    visitState.set(u, 1);
    const dataTargets = outDataEdges.get(u) || [];
    for (const w of dataTargets) {
      const v = w.targetNodeId;
      const st = visitState.get(v);
      if (st === 1) {
        // True data feedback loop back-edge: break here
        continue;
      }
      dagEdges.push({ source: u, target: v });
      if (st === 0) {
        dfsData(v);
      }
    }
    visitState.set(u, 2);
  };

  // Start from pure sources & data heads first
  for (const n of startOrder) {
    if ((dataInDegree.get(n.id) || 0) === 0 && visitState.get(n.id) === 0) {
      dfsData(n.id);
    }
  }
  // Then start from feedback-loop heads (nodes receiving a right-to-left feedback wire)
  const loopHeads = startOrder.filter((n) => hasIncomingBackEdge.has(n.id));
  for (const n of loopHeads) {
    if (visitState.get(n.id) === 0) {
      dfsData(n.id);
    }
  }
  // Finally visit any remaining nodes
  for (const n of startOrder) {
    if (visitState.get(n.id) === 0) {
      dfsData(n.id);
    }
  }

  // Deduplicate forward DAG edges and build reachability helper for safe control-edge inclusion
  const edgeSeen = new Set<string>();
  const uniqueDagEdges: Array<{ source: string; target: string }> = [];
  const adj = new Map<string, string[]>();
  nodes.forEach((n) => adj.set(n.id, []));

  const canReach = (fromId: string, toId: string): boolean => {
    if (fromId === toId) return true;
    const seen = new Set<string>([fromId]);
    const stack = [fromId];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      for (const nxt of adj.get(cur) || []) {
        if (nxt === toId) return true;
        if (!seen.has(nxt)) {
          seen.add(nxt);
          stack.push(nxt);
        }
      }
    }
    return false;
  };

  const addDagEdge = (source: string, target: string) => {
    const key = `${source}->${target}`;
    if (edgeSeen.has(key)) return;
    if (canReach(target, source)) return; // Would introduce a cycle
    edgeSeen.add(key);
    uniqueDagEdges.push({ source, target });
    adj.get(source)!.push(target);
  };

  for (const e of dagEdges) {
    addDagEdge(e.source, e.target);
  }
  // Now safely add clock/reset/load fanout edges that do not create cycles
  for (const n of startOrder) {
    for (const w of outCtrlEdges.get(n.id) || []) {
      addDagEdge(w.sourceNodeId, w.targetNodeId);
    }
  }

  // 2. Longest-path rank assignment strictly on acyclic uniqueDagEdges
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

  // 3. Compact isolated leaf sources closer to their first consumer (keep primary board clock at col 0)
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

  // 4. Dense rank normalization: zero empty logical ranks (0, 1, 2, ...)
  const distinctRanks = Array.from(new Set(nodes.map((n) => rank.get(n.id) ?? 0))).sort(
    (a, b) => a - b
  );
  const denseRankMap = new Map<number, number>();
  distinctRanks.forEach((r, idx) => denseRankMap.set(r, idx));

  const totalCols = distinctRanks.length;
  // Fold overly wide schematics (e.g. 6-8+ rank chains/rings) into balanced horizontal bands
  // instead of stretching them into a tiny ultra-wide strip.
  const maxCols = totalCols <= 4 ? totalCols : totalCols <= 8 ? 4 : 5;

  const bands = new Map<number, Map<number, CanvasNode[]>>();
  for (const n of nodes) {
    const dr = denseRankMap.get(rank.get(n.id) ?? 0) ?? 0;
    const bandIdx = Math.floor(dr / maxCols);
    const colInBand = dr % maxCols;
    if (!bands.has(bandIdx)) bands.set(bandIdx, new Map());
    const bandCols = bands.get(bandIdx)!;
    const arr = bandCols.get(colInBand) || [];
    arr.push(n);
    bandCols.set(colInBand, arr);
  }

  // 5. Assign compact coordinates per band with barycenter vertical ordering and clear routing highway between bands
  const placedCenterY = new Map<string, number>();
  const colStep = Math.round((nodeWidth + 84) / 20) * 20; // 380px exact (84px clear wire corridor)
  const rowGap = 36;
  const bandGapY = 100; // Generous horizontal routing channel between wrapped bands
  const resultMap = new Map<string, CanvasNode>();

  const sortedBandIndices = Array.from(bands.keys()).sort((a, b) => a - b);
  let bandTopY = 40;

  for (const bandIdx of sortedBandIndices) {
    const bandCols = bands.get(bandIdx)!;
    const sortedColIndices = Array.from(bandCols.keys()).sort((a, b) => a - b);
    let bandMaxBottom = bandTopY;

    for (const colIdx of sortedColIndices) {
      const colNodes = bandCols.get(colIdx) || [];
      colNodes.sort((a, b) => {
        const getBary = (node: CanvasNode) => {
          const linkedY: number[] = [];
          for (const w of validWires) {
            if (isControlFanoutEdge(w, sourceOutDegree)) continue;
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
        return compareNatural(a.instanceName || a.id, b.instanceName || b.id);
      });

      let curY = bandTopY;
      for (const n of colNodes) {
        const h = getNodeHeightFn(n);
        const snappedX = Math.round((40 + colIdx * colStep) / 20) * 20;
        const snappedY = Math.round(curY / 20) * 20;
        placedCenterY.set(n.id, snappedY + h / 2);
        resultMap.set(n.id, { ...n, x: snappedX, y: snappedY });
        bandMaxBottom = Math.max(bandMaxBottom, snappedY + h);
        curY = snappedY + h + rowGap;
      }
    }

    bandTopY = Math.round((bandMaxBottom + bandGapY) / 20) * 20;
  }

  return nodes.map((n) => resultMap.get(n.id) || n);
}
