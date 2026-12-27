import { CanvasNode, CanvasWire } from '../types/fpga';
import {
  SCHEMATIC_COL_STEP,
  SCHEMATIC_GRID_SIZE,
  SCHEMATIC_NODE_WIDTH,
  SCHEMATIC_PORT_STUB_LEN,
  snapToSchematicGrid,
} from './wireRouter';

const CONNECTOR_SOURCE_PRIORITY = new Set([
  'board_colorlight_5a75e',
  'j19_inputs',
  'ice_input_pin',
  'ice_constant',
]);

const PRIMARY_CLOCK_BLOCKS = new Set([
  'board_colorlight_5a75e',
  'ecppll',
  'ice_input_pin',
]);

const OUTPUT_SINK_BLOCKS = new Set([
  'ice_output_pin',
  'j20_outputs',
  'hub75_j1_output',
]);

const GLOBAL_FANOUT_PORT_REGEX = /^(clk|clka|clkb|clock|clk_in|clk_25m|clk_50m|rst|rst_n|reset|resetn|load|tic|en|ce)$/i;
const CLOCK_PORT_REGEX = /^(clk|clka|clkb|clock|clk_in|clk_25m|clk_50m|clki|clkop|clkos|pix_clk)$/i;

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

function isClockFanoutEdge(wire: CanvasWire): boolean {
  return CLOCK_PORT_REGEX.test(wire.targetPortId) || CLOCK_PORT_REGEX.test(wire.sourcePortId);
}

function compareNatural(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Vivado IP Integrator-style "Regenerate Layout":
 * - Strictly left-to-right topological layering (NO arbitrary band/row folding!)
 * - Three symmetric horizontal lanes aligned on exact 20px grid lines:
 *     Top lane    : leaf output sinks (e.g. LED0..LED3, J20_OUT)
 *     Spine lane  : primary clock/source & main left-to-right dataflow chain/ring
 *     Bottom lane : support/control generators, constants, and auxiliary inputs (e.g. CONST -> Heartbeat, J19_IN)
 * - Adaptive 20px-snapped corridor spacing proportional to actual net density between adjacent columns.
 */
export function computeCompactTidyLayout(
  nodes: CanvasNode[],
  wires: CanvasWire[],
  getNodeHeightFn: (node: CanvasNode) => number,
  nodeWidth = SCHEMATIC_NODE_WIDTH
): CanvasNode[] {
  if (nodes.length === 0) return nodes;

  const noteNodes = nodes.filter((n) => n.blockId === 'basic_info');
  if (noteNodes.length > 0) {
    const hwNodes = nodes.filter((n) => n.blockId !== 'basic_info');
    const laidOutHw =
      hwNodes.length > 0
        ? computeCompactTidyLayout(hwNodes, wires, getNodeHeightFn, nodeWidth)
        : [];
    let noteCursorX = 40;
    let noteRowY = 40;
    let rowMaxH = 0;
    const maxRowWidth = 1400;
    const laidOutNotes: CanvasNode[] = [];
    for (const note of noteNodes) {
      const nw = snapToSchematicGrid(note.width ?? 360, SCHEMATIC_GRID_SIZE);
      const nh = snapToSchematicGrid(note.height ?? 180, SCHEMATIC_GRID_SIZE);
      if (noteCursorX > 40 && noteCursorX + nw > maxRowWidth) {
        noteCursorX = 40;
        noteRowY = snapToSchematicGrid(noteRowY + rowMaxH + 40, SCHEMATIC_GRID_SIZE);
        rowMaxH = 0;
      }
      laidOutNotes.push({ ...note, x: noteCursorX, y: noteRowY });
      noteCursorX = snapToSchematicGrid(noteCursorX + nw + 40, SCHEMATIC_GRID_SIZE);
      rowMaxH = Math.max(rowMaxH, nh);
    }
    const notesBottom = snapToSchematicGrid(noteRowY + rowMaxH + 60, SCHEMATIC_GRID_SIZE);
    const minHwY =
      laidOutHw.length > 0 ? Math.min(...laidOutHw.map((n) => n.y)) : notesBottom;
    const shiftY =
      laidOutHw.length > 0 && minHwY < notesBottom
        ? snapToSchematicGrid(notesBottom - minHwY, SCHEMATIC_GRID_SIZE)
        : 0;
    const byId = new Map<string, CanvasNode>();
    for (const n of laidOutNotes) byId.set(n.id, n);
    for (const n of laidOutHw) byId.set(n.id, shiftY > 0 ? { ...n, y: n.y + shiftY } : n);
    return nodes.map((n) => byId.get(n.id) || n);
  }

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

  // Separate primary dataflow edges from global clock/reset/load fanout edges
  const outDataEdges = new Map<string, CanvasWire[]>();
  const inDataEdges = new Map<string, CanvasWire[]>();
  const outCtrlEdges = new Map<string, CanvasWire[]>();
  const inCtrlEdges = new Map<string, CanvasWire[]>();
  const inDegree = new Map<string, number>();
  const dataInDegree = new Map<string, number>();

  nodes.forEach((n) => {
    outDataEdges.set(n.id, []);
    inDataEdges.set(n.id, []);
    outCtrlEdges.set(n.id, []);
    inCtrlEdges.set(n.id, []);
    inDegree.set(n.id, 0);
    dataInDegree.set(n.id, 0);
  });

  for (const w of validWires) {
    inDegree.set(w.targetNodeId, (inDegree.get(w.targetNodeId) || 0) + 1);
    if (isControlFanoutEdge(w, sourceOutDegree)) {
      outCtrlEdges.get(w.sourceNodeId)!.push(w);
      inCtrlEdges.get(w.targetNodeId)!.push(w);
    } else {
      outDataEdges.get(w.sourceNodeId)!.push(w);
      inDataEdges.get(w.targetNodeId)!.push(w);
      dataInDegree.set(w.targetNodeId, (dataInDegree.get(w.targetNodeId) || 0) + 1);
    }
  }

  // Sort outgoing edges to preserve forward spatial flow & natural numbering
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

  // 1. Cycle-safe DFS strictly on primary dataflow edges so sequential rings break cleanly at the feedback wire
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

  const hasIncomingBackEdge = new Set<string>();
  for (const w of validWires) {
    const src = nodeMap.get(w.sourceNodeId)!;
    const tgt = nodeMap.get(w.targetNodeId)!;
    if (src.x > tgt.x + 20 && !isControlFanoutEdge(w, sourceOutDegree)) {
      hasIncomingBackEdge.add(w.targetNodeId);
    }
  }

  const visitState = new Map<string, 0 | 1 | 2>();
  nodes.forEach((n) => visitState.set(n.id, 0));
  const dataDagEdges: Array<{ source: string; target: string }> = [];

  const dfsData = (u: string) => {
    visitState.set(u, 1);
    for (const w of outDataEdges.get(u) || []) {
      const v = w.targetNodeId;
      const st = visitState.get(v);
      if (st === 1) continue; // Break true feedback cycle back-edge here
      dataDagEdges.push({ source: u, target: v });
      if (st === 0) dfsData(v);
    }
    visitState.set(u, 2);
  };

  for (const n of startOrder) {
    if ((dataInDegree.get(n.id) || 0) === 0 && visitState.get(n.id) === 0) {
      dfsData(n.id);
    }
  }
  for (const n of startOrder.filter((x) => hasIncomingBackEdge.has(x.id))) {
    if (visitState.get(n.id) === 0) dfsData(n.id);
  }
  for (const n of startOrder) {
    if (visitState.get(n.id) === 0) dfsData(n.id);
  }

  // Deduplicate acyclic data DAG edges
  const edgeSeen = new Set<string>();
  const uniqueDagEdges: Array<{ source: string; target: string }> = [];
  const dagOut = new Map<string, string[]>();
  const dagIn = new Map<string, string[]>();
  nodes.forEach((n) => {
    dagOut.set(n.id, []);
    dagIn.set(n.id, []);
  });

  const canReach = (fromId: string, toId: string): boolean => {
    if (fromId === toId) return true;
    const seen = new Set<string>([fromId]);
    const stack = [fromId];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      for (const nxt of dagOut.get(cur) || []) {
        if (nxt === toId) return true;
        if (!seen.has(nxt)) {
          seen.add(nxt);
          stack.push(nxt);
        }
      }
    }
    return false;
  };

  for (const e of dataDagEdges) {
    const key = `${e.source}->${e.target}`;
    if (edgeSeen.has(key) || canReach(e.target, e.source)) continue;
    edgeSeen.add(key);
    uniqueDagEdges.push(e);
    dagOut.get(e.source)!.push(e.target);
    dagIn.get(e.target)!.push(e.source);
  }

  // 2. Longest-path rank assignment strictly on the primary dataflow DAG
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

  // 3. Identify pure primary clock/board sources and secondary control generators
  const isSupportGenerator = new Set<string>();
  const isPurePrimarySource = new Set<string>();

  for (const n of nodes) {
    const dOut = outDataEdges.get(n.id) || [];
    const cOut = outCtrlEdges.get(n.id) || [];
    const dIn = inDataEdges.get(n.id) || [];
    const cIn = inCtrlEdges.get(n.id) || [];
    const allCtrlOut = dOut.length === 0 && cOut.length > 0;

    if (allCtrlOut && dIn.length === 0 && cIn.length === 0) {
      isPurePrimarySource.add(n.id);
    } else if (allCtrlOut && !PRIMARY_CLOCK_BLOCKS.has(n.blockId)) {
      isSupportGenerator.add(n.id);
    }
  }

  // Constants / leaf sources that exclusively feed a support generator also belong in the support lane
  const isSupportNode = new Set<string>(isSupportGenerator);
  let expandedSupport = true;
  while (expandedSupport) {
    expandedSupport = false;
    for (const n of nodes) {
      if (isSupportNode.has(n.id) || isPurePrimarySource.has(n.id)) continue;
      if ((inDegree.get(n.id) || 0) === 0) {
        const dOuts = outDataEdges.get(n.id) || [];
        const cOuts = outCtrlEdges.get(n.id) || [];
        if (dOuts.length > 0 && cOuts.length === 0 && dOuts.every((w) => isSupportNode.has(w.targetNodeId))) {
          isSupportNode.add(n.id);
          expandedSupport = true;
        }
      }
    }
  }

  // 4. Push non-support data components strictly to the right of any external clock source (e.g. BOARD/PLL -> CPU/xbar)
  //    while keeping support generators (e.g. Heartbeat) tucked cleanly below the spine instead of widening the chain.
  const dataCompId = new Map<string, number>();
  let nextComp = 0;
  for (const n of nodes) {
    if (dataCompId.has(n.id)) continue;
    const comp = nextComp++;
    const stack = [n.id];
    dataCompId.set(n.id, comp);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      for (const e of [...(dagOut.get(cur) || []), ...(dagIn.get(cur) || [])]) {
        if (!dataCompId.has(e)) {
          dataCompId.set(e, comp);
          stack.push(e);
        }
      }
    }
  }

  for (let pass = 0; pass < nodes.length; pass++) {
    let changed = false;
    for (const w of validWires) {
      if (!isControlFanoutEdge(w, sourceOutDegree)) continue;
      const src = nodeMap.get(w.sourceNodeId)!;
      const tgt = nodeMap.get(w.targetNodeId)!;
      // Support generators (like Heartbeat driving DFF.load) stay below their targets rather than pushing the spine right
      if (isSupportNode.has(src.id)) continue;
      // Only enforce left-to-right ordering for primary clock/reset sources feeding downstream data components
      const srcComp = dataCompId.get(src.id)!;
      const tgtComp = dataCompId.get(tgt.id)!;
      if (srcComp === tgtComp) continue;
      if (isSupportNode.has(tgt.id)) continue;
      if (!isPurePrimarySource.has(src.id) && !isClockFanoutEdge(w)) continue;

      const needed = (rank.get(src.id) ?? 0) + 1;
      const curTgt = rank.get(tgt.id) ?? 0;
      if (curTgt < needed) {
        const delta = needed - curTgt;
        for (const member of nodes) {
          if (dataCompId.get(member.id) === tgtComp) {
            rank.set(member.id, (rank.get(member.id) ?? 0) + delta);
          }
        }
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Place pure primary clock sources (e.g. clk_25m) immediately left of their earliest non-support consumer
  for (const id of isPurePrimarySource) {
    const consumers = (outCtrlEdges.get(id) || [])
      .map((w) => w.targetNodeId)
      .filter((tid) => !isSupportNode.has(tid));
    if (consumers.length > 0) {
      const minConsumerRank = Math.min(...consumers.map((tid) => rank.get(tid) ?? 1));
      rank.set(id, minConsumerRank - 1);
    }
  }

  // Compact isolated leaf data sources (like J19_IN or CONST 500) directly left of their consumer
  for (const n of nodes) {
    if (PRIMARY_CLOCK_BLOCKS.has(n.blockId) && isPurePrimarySource.has(n.id)) continue;
    if (isSupportGenerator.has(n.id)) continue;
    const ins = dagIn.get(n.id) || [];
    const outs = dagOut.get(n.id) || [];
    if (ins.length === 0 && (inCtrlEdges.get(n.id) || []).length === 0 && outs.length > 0) {
      const minChildRank = Math.min(...outs.map((t) => rank.get(t) ?? 1));
      if (rank.get(n.id) !== minChildRank - 1) {
        rank.set(n.id, minChildRank - 1);
      }
    }
  }

  // For support generators with no upstream data dependency, align cleanly under their earliest consumer column
  for (const id of isSupportGenerator) {
    const ins = dagIn.get(id) || [];
    const targets = (outCtrlEdges.get(id) || []).map((w) => w.targetNodeId);
    if (targets.length === 0) continue;
    const minTargetRank = Math.min(...targets.map((tid) => rank.get(tid) ?? 0));
    if (ins.length === 0) {
      rank.set(id, minTargetRank);
    } else {
      const minPredRank = Math.max(...ins.map((pid) => rank.get(pid) ?? 0));
      // Keep upstream constant immediately left of the support generator, tucked cleanly under the spine
      if (minPredRank < minTargetRank) {
        rank.set(id, minTargetRank + 1);
        for (const pid of ins) {
          if (isSupportNode.has(pid) && (dagIn.get(pid) || []).length === 0) {
            rank.set(pid, minTargetRank);
          }
        }
      }
    }
  }

  // 5. Dense rank normalization: zero empty columns (0, 1, 2, ..., totalCols - 1)
  const distinctRanks = Array.from(new Set(nodes.map((n) => rank.get(n.id) ?? 0))).sort(
    (a, b) => a - b
  );
  const denseRankMap = new Map<number, number>();
  distinctRanks.forEach((r, idx) => denseRankMap.set(r, idx));
  nodes.forEach((n) => rank.set(n.id, denseRankMap.get(rank.get(n.id) ?? 0) ?? 0));
  const totalCols = distinctRanks.length;

  // 6. Classify nodes into 3 symmetric horizontal lanes:
  //    -1 (top)    : leaf output sinks (LED0..LED3, J20_OUT, etc.)
  //     0 (spine)  : main left-to-right dataflow & clock chain
  //    +1 (bottom) : support generators, constants, and secondary input blocks (J19_IN)
  const colBuckets = new Map<number, CanvasNode[]>();
  for (let c = 0; c < totalCols; c++) colBuckets.set(c, []);
  for (const n of nodes) {
    colBuckets.get(rank.get(n.id) ?? 0)!.push(n);
  }

  const laneOf = new Map<string, -1 | 0 | 1>();
  for (const n of nodes) {
    if (isSupportNode.has(n.id)) {
      laneOf.set(n.id, 1);
      continue;
    }
    const dOut = outDataEdges.get(n.id) || [];
    const cOut = outCtrlEdges.get(n.id) || [];
    const dIn = inDataEdges.get(n.id) || [];
    const cIn = inCtrlEdges.get(n.id) || [];

    const isLeafSink =
      dOut.length === 0 &&
      cOut.length === 0 &&
      (dIn.length > 0 || cIn.length > 0) &&
      OUTPUT_SINK_BLOCKS.has(n.blockId);

    const isAuxInput =
      dIn.length === 0 &&
      cIn.length === 0 &&
      !isPurePrimarySource.has(n.id) &&
      n.blockId === 'j19_inputs';

    if (isAuxInput) {
      laneOf.set(n.id, 1);
    } else if (isLeafSink) {
      laneOf.set(n.id, -1);
    } else {
      laneOf.set(n.id, 0);
    }
  }

  // If a column has NO spine nodes (only top sinks, e.g. final J20_OUT column), keep single sink on spine for straight wire.
  // If a column has multiple top sinks AND a spine node (e.g. blinky col 3: J20_OUT, EBR, HUB75_J1), balance cleanly.
  for (let c = 0; c < totalCols; c++) {
    const colNodes = colBuckets.get(c)!;
    const tops = colNodes.filter((n) => laneOf.get(n.id) === -1);
    const spines = colNodes.filter((n) => laneOf.get(n.id) === 0);
    const bots = colNodes.filter((n) => laneOf.get(n.id) === 1);

    if (spines.length === 0 && tops.length === 1 && bots.length === 0) {
      laneOf.set(tops[0].id, 0);
    } else if (spines.length > 0 && tops.length >= 2 && bots.length === 0) {
      // Keep HUB75 / lower peripheral symmetrically below the spine when paired with J20_OUT above
      tops.sort((a, b) => {
        const aHub = a.blockId === 'hub75_j1_output' ? 1 : 0;
        const bHub = b.blockId === 'hub75_j1_output' ? 1 : 0;
        if (aHub !== bHub) return aHub - bHub;
        if (Math.abs(a.y - b.y) > 10) return a.y - b.y;
        return compareNatural(a.instanceName || a.id, b.instanceName || b.id);
      });
      const half = Math.ceil(tops.length / 2);
      for (let i = half; i < tops.length; i++) {
        laneOf.set(tops[i].id, 1);
      }
    }
  }

  // 7. Compute clean, adaptive 20px-snapped X coordinates per column based on corridor net density
  const colX: number[] = new Array(totalCols).fill(40);
  const baseMinCorridorGap = SCHEMATIC_PORT_STUB_LEN * 2 + SCHEMATIC_GRID_SIZE * 4; // 120px box gap (80px tip gap = 3 clear 20px tracks)
  const medCorridorGap = SCHEMATIC_PORT_STUB_LEN * 2 + SCHEMATIC_GRID_SIZE * 5; // 140px box gap (100px tip gap = 4 clear 20px tracks)
  const denseCorridorGap = SCHEMATIC_COL_STEP - SCHEMATIC_NODE_WIDTH; // 180px box gap (140px tip gap = 6 clear 20px tracks)

  for (let c = 0; c < totalCols - 1; c++) {
    // Count distinct nets crossing directly between column c and column c + 1
    const crossingNets = new Set<string>();
    for (const w of validWires) {
      const sr = rank.get(w.sourceNodeId) ?? 0;
      const tr = rank.get(w.targetNodeId) ?? 0;
      if (Math.min(sr, tr) <= c && Math.max(sr, tr) > c) {
        crossingNets.add(`${w.sourceNodeId}:${w.sourcePortId}`);
      }
    }
    const count = crossingNets.size;
    const minRequiredGap =
      SCHEMATIC_PORT_STUB_LEN * 2 +
      SCHEMATIC_GRID_SIZE * 2 +
      Math.max(0, count - 1) * SCHEMATIC_GRID_SIZE;
    const baseRawGap =
      nodeWidth === SCHEMATIC_NODE_WIDTH
        ? count >= 5
          ? denseCorridorGap
          : count >= 3
          ? medCorridorGap
          : baseMinCorridorGap
        : denseCorridorGap;
    const rawGap = Math.max(baseRawGap, minRequiredGap);
    const step = snapToSchematicGrid(nodeWidth + rawGap, SCHEMATIC_GRID_SIZE);
    colX[c + 1] = snapToSchematicGrid(colX[c] + step, SCHEMATIC_GRID_SIZE);
  }

  // 8. Compute uniform symmetric lane Y baselines with generous 80px horizontal routing channels
  const rowGap = SCHEMATIC_GRID_SIZE * 3; // 60px gap between stacked blocks inside same lane
  const channelGapY = SCHEMATIC_GRID_SIZE * 4; // 80px (3 interior 20px horizontal tracks between lanes)

  const heightOf = (n: CanvasNode) => getNodeHeightFn(n);
  let maxTopStackH = 0;
  let maxSpineStackH = 0;

  for (let c = 0; c < totalCols; c++) {
    const colNodes = colBuckets.get(c)!;
    const topNodes = colNodes.filter((n) => laneOf.get(n.id) === -1);
    const spineNodes = colNodes.filter((n) => laneOf.get(n.id) === 0);

    if (topNodes.length > 0) {
      const h = topNodes.reduce((s, n) => s + heightOf(n), 0) + (topNodes.length - 1) * rowGap;
      maxTopStackH = Math.max(maxTopStackH, h);
    }
    if (spineNodes.length > 0) {
      const h = spineNodes.reduce((s, n) => s + heightOf(n), 0) + (spineNodes.length - 1) * rowGap;
      maxSpineStackH = Math.max(maxSpineStackH, h);
    }
  }

  const topLaneY = 40;
  const spineLaneY =
    maxTopStackH > 0
      ? snapToSchematicGrid(topLaneY + maxTopStackH + channelGapY, SCHEMATIC_GRID_SIZE)
      : topLaneY;
  const bottomLaneY = snapToSchematicGrid(
    spineLaneY + maxSpineStackH + channelGapY,
    SCHEMATIC_GRID_SIZE
  );

  // Place every node on exact 20px grid coordinates inside its column & lane
  const resultMap = new Map<string, CanvasNode>();
  const sortInLane = (list: CanvasNode[]) =>
    list.sort((a, b) => {
      if (Math.abs(a.y - b.y) > 10) return a.y - b.y;
      return compareNatural(a.instanceName || a.id, b.instanceName || b.id);
    });

  for (let c = 0; c < totalCols; c++) {
    const x = colX[c];
    const colNodes = colBuckets.get(c)!;
    const topNodes = sortInLane(colNodes.filter((n) => laneOf.get(n.id) === -1));
    const spineNodes = sortInLane(colNodes.filter((n) => laneOf.get(n.id) === 0));
    const bottomNodes = sortInLane(colNodes.filter((n) => laneOf.get(n.id) === 1));

    // Top lane: align bottom edges cleanly right above the horizontal routing channel
    const topTotalH =
      topNodes.length > 0
        ? topNodes.reduce((s, n) => s + heightOf(n), 0) + (topNodes.length - 1) * rowGap
        : 0;
    let curTopY =
      maxTopStackH > 0
        ? snapToSchematicGrid(topLaneY + (maxTopStackH - topTotalH), SCHEMATIC_GRID_SIZE)
        : topLaneY;
    for (const n of topNodes) {
      const y = snapToSchematicGrid(curTopY, SCHEMATIC_GRID_SIZE);
      resultMap.set(n.id, { ...n, x, y });
      curTopY = y + heightOf(n) + rowGap;
    }

    // Spine lane: vertically centered cleanly around spine baseline
    const spineTotalH =
      spineNodes.length > 0
        ? spineNodes.reduce((s, n) => s + heightOf(n), 0) + (spineNodes.length - 1) * rowGap
        : 0;
    let curSpineY = snapToSchematicGrid(
      spineLaneY + Math.max(0, (maxSpineStackH - spineTotalH) / 2),
      SCHEMATIC_GRID_SIZE
    );
    for (const n of spineNodes) {
      const y = snapToSchematicGrid(curSpineY, SCHEMATIC_GRID_SIZE);
      resultMap.set(n.id, { ...n, x, y });
      curSpineY = y + heightOf(n) + rowGap;
    }

    // Bottom lane: top-aligned cleanly beneath the horizontal routing channel
    let curBottomY = bottomLaneY;
    for (const n of bottomNodes) {
      const y = snapToSchematicGrid(curBottomY, SCHEMATIC_GRID_SIZE);
      resultMap.set(n.id, { ...n, x, y });
      curBottomY = y + heightOf(n) + rowGap;
    }
  }

  return nodes.map((n) => resultMap.get(n.id) || n);
}
