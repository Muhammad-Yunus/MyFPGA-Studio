import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  FileCode,
  GitBranch,
  Hand,
  Maximize,
  Maximize2,
  Minimize2,
  MousePointer,
  PanelRightOpen,
  Plus,
  Redo2,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getAllCatalogBlocks, getIpBlock } from '../data/ipCatalog';
import { BlockColorTheme, CanvasNode, CanvasWire, FpgaProject, IpBlockDefinition, IpPort } from '../types/fpga';
import { CONNECTOR_BLOCK_IDS, generateTopVerilog, downloadTextFile } from '../utils/codeGenerators';
import { parseVerilogModule } from '../utils/verilogParser';
import { HardwareSymbol } from '../components/HardwareSymbol';
import { VerilogCodeEditor } from '../components/VerilogCodeEditor';
import { CreateIpBlockModal } from '../components/CreateIpBlockModal';

interface CanvasWorkspaceViewProps {
  project: FpgaProject;
  customIpBlocks?: IpBlockDefinition[];
  onSaveCustomIp?: (block: IpBlockDefinition) => Promise<void>;
  onUpdateProject: (updater: (prev: FpgaProject) => FpgaProject, logMsg?: string) => void;
}

const NODE_WIDTH = 296;
const HEADER_HEIGHT = 44;
const PORT_ROW_HEIGHT = 24;
const BODY_PADDING_Y = 12;

const THEME_BLOCK_COLORS: Record<
  BlockColorTheme,
  { bg: string; text: string; border: string; portBg: string; subText: string }
> = {
  brown: {
    bg: '#C86D3B',
    text: '#FFFFFF',
    border: '#A9572B',
    portBg: '#FFFFFF',
    subText: 'rgba(255,255,255,0.85)',
  },
  orange: {
    bg: '#E47128',
    text: '#FFFFFF',
    border: '#C65D1B',
    portBg: '#FFFFFF',
    subText: 'rgba(255,255,255,0.88)',
  },
  gold: {
    bg: '#F3C65F',
    text: '#1E293B',
    border: '#D5A235',
    portBg: '#334155',
    subText: '#334155',
  },
  teal: {
    bg: '#00979D',
    text: '#FFFFFF',
    border: '#007A80',
    portBg: '#FFFFFF',
    subText: 'rgba(255,255,255,0.88)',
  },
};

function getNodeEffectivePorts(node: CanvasNode, def: IpBlockDefinition | undefined): IpPort[] {
  if (node.portsOverride && node.portsOverride.length > 0) {
    return node.portsOverride;
  }
  if (!def) return [];
  if (node.customVerilog && !CONNECTOR_BLOCK_IDS.has(def.id)) {
    const parsed = parseVerilogModule(node.customVerilog);
    if (parsed.errors.length === 0 && parsed.ports.length > 0) {
      return parsed.ports;
    }
  }
  return def.ports;
}

function getNodeHeight(node: CanvasNode, def: IpBlockDefinition | undefined): number {
  if (!def) return 116;
  const ports = getNodeEffectivePorts(node, def);
  const inputs = ports.filter((p) => p.direction === 'input').length;
  const outputs = ports.filter((p) => p.direction !== 'input').length;
  const rows = Math.max(inputs, outputs, 2);
  // 2px outer border (1px top + 1px bottom) + header + body padding + port rows
  return 2 + HEADER_HEIGHT + BODY_PADDING_Y * 2 + rows * PORT_ROW_HEIGHT;
}

function getPortPosition(
  node: CanvasNode,
  def: IpBlockDefinition | undefined,
  portId: string
): { x: number; y: number; direction: 'input' | 'output' } {
  if (!def) return { x: node.x, y: node.y + 56, direction: 'input' };
  const ports = getNodeEffectivePorts(node, def);
  const inputs = ports.filter((p) => p.direction === 'input');
  const outputs = ports.filter((p) => p.direction !== 'input');

  // Outer div has 1px border (box-border), header has exact HEADER_HEIGHT,
  // body starts at node.y + 1 + HEADER_HEIGHT, ports start at +BODY_PADDING_Y.
  const basePortY = node.y + 1 + HEADER_HEIGHT + BODY_PADDING_Y;

  const inIdx = inputs.findIndex((p) => p.id === portId);
  if (inIdx !== -1) {
    return {
      x: node.x,
      y: basePortY + inIdx * PORT_ROW_HEIGHT + PORT_ROW_HEIGHT / 2,
      direction: 'input',
    };
  }

  const outIdx = outputs.findIndex((p) => p.id === portId);
  if (outIdx !== -1) {
    return {
      x: node.x + NODE_WIDTH,
      y: basePortY + outIdx * PORT_ROW_HEIGHT + PORT_ROW_HEIGHT / 2,
      direction: 'output',
    };
  }

  return { x: node.x + NODE_WIDTH / 2, y: basePortY + 20, direction: 'output' };
}

interface NodeRect {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const NODE_CLEARANCE = 12;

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
    for (const r of obstacles) {
      if (ax > r.x1 && ax < r.x2 && maxY > r.y1 && minY < r.y2) return false;
    }
    return true;
  }
  if (ay === by) {
    const minX = Math.min(ax, bx);
    const maxX = Math.max(ax, bx);
    if (minX === maxX) return true;
    for (const r of obstacles) {
      if (ay > r.y1 && ay < r.y2 && maxX > r.x1 && minX < r.x2) return false;
    }
    return true;
  }
  return false;
}

function simplifyOrthogonalPoints(raw: Array<[number, number]>): Array<[number, number]> {
  const deduped: Array<[number, number]> = [];
  for (const pt of raw) {
    const last = deduped[deduped.length - 1];
    if (!last || last[0] !== pt[0] || last[1] !== pt[1]) {
      deduped.push(pt);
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

function ptsToPath(pts: Array<[number, number]>): string {
  const clean = simplifyOrthogonalPoints(pts);
  return clean.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ');
}

function runHananAStar(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  obstacles: NodeRect[],
  wireIdx: number,
  spreadLanes: boolean
): Array<[number, number]> | null {
  const track = spreadLanes ? (wireIdx % 5) * 7 : 0;
  const xSet = new Set<number>([sx, tx]);
  const ySet = new Set<number>([sy, ty]);

  if (tx > sx + 8) {
    const laneShift = spreadLanes ? ((wireIdx % 5) - 2) * 8 : 0;
    xSet.add(Math.round((sx + tx) / 2 + laneShift));
  }
  ySet.add(Math.round((sy + ty) / 2));

  let minX = Math.min(sx, tx);
  let maxX = Math.max(sx, tx);
  let minY = Math.min(sy, ty);
  let maxY = Math.max(sy, ty);

  for (const r of obstacles) {
    xSet.add(r.x1);
    xSet.add(r.x2);
    ySet.add(r.y1);
    ySet.add(r.y2);
    if (track > 0) {
      xSet.add(r.x1 - track);
      xSet.add(r.x2 + track);
      ySet.add(r.y1 - track);
      ySet.add(r.y2 + track);
    }
    minX = Math.min(minX, r.x1);
    maxX = Math.max(maxX, r.x2);
    minY = Math.min(minY, r.y1);
    maxY = Math.max(maxY, r.y2);
  }

  xSet.add(minX - 24 - track);
  xSet.add(maxX + 24 + track);
  ySet.add(minY - 24 - track);
  ySet.add(maxY + 24 + track);

  // Add gap midpoints between sorted obstacle boundaries for centered corridors
  const rawXs = Array.from(xSet).sort((a, b) => a - b);
  for (let i = 0; i < rawXs.length - 1; i++) {
    const gap = rawXs[i + 1] - rawXs[i];
    if (gap >= 24) {
      xSet.add(Math.round((rawXs[i] + rawXs[i + 1]) / 2));
    }
  }
  const rawYs = Array.from(ySet).sort((a, b) => a - b);
  for (let i = 0; i < rawYs.length - 1; i++) {
    const gap = rawYs[i + 1] - rawYs[i];
    if (gap >= 24) {
      ySet.add(Math.round((rawYs[i] + rawYs[i + 1]) / 2));
    }
  }

  const xs = Array.from(xSet).sort((a, b) => a - b);
  const ys = Array.from(ySet).sort((a, b) => a - b);
  const nx = xs.length;
  const ny = ys.length;

  const sxi = xs.indexOf(sx);
  const syi = ys.indexOf(sy);
  const txi = xs.indexOf(tx);
  const tyi = ys.indexOf(ty);
  if (sxi === -1 || syi === -1 || txi === -1 || tyi === -1) return null;

  // State index = ((yi * nx + xi) * 2 + dir), dir: 0=horizontal, 1=vertical
  const totalStates = nx * ny * 2;
  const gScore = new Float64Array(totalStates);
  gScore.fill(Infinity);
  const parent = new Int32Array(totalStates);
  parent.fill(-1);
  const closed = new Uint8Array(totalStates);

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

  const BEND_COST = 65;
  let goalState = -1;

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
      goalState = u;
      break;
    }

    const cx = xs[xi];
    const cy = ys[yi];

    // Horizontal steps: xi - 1, xi + 1
    for (const nxi of [xi - 1, xi + 1]) {
      if (nxi < 0 || nxi >= nx) continue;
      const nxp = xs[nxi];
      if (!isSegmentClear(cx, cy, nxp, cy, obstacles)) continue;
      const v = (yi * nx + nxi) * 2 + 0;
      if (closed[v]) continue;
      const stepCost = Math.abs(nxp - cx) + (dir === 1 ? BEND_COST : 0);
      const ng = gScore[u] + stepCost;
      if (ng < gScore[v]) {
        gScore[v] = ng;
        parent[v] = u;
        const h = Math.abs(tx - nxp) + Math.abs(ty - cy);
        pushHeap(v, ng + h);
      }
    }

    // Vertical steps: yi - 1, yi + 1
    for (const nyi of [yi - 1, yi + 1]) {
      if (nyi < 0 || nyi >= ny) continue;
      const nyp = ys[nyi];
      if (!isSegmentClear(cx, cy, cx, nyp, obstacles)) continue;
      const v = (nyi * nx + xi) * 2 + 1;
      if (closed[v]) continue;
      const turnIntoTarget = nxiEqualsTarget(xi, nyi, txi, tyi) ? BEND_COST : 0;
      const stepCost = Math.abs(nyp - cy) + (dir === 0 ? BEND_COST : 0) + turnIntoTarget;
      const ng = gScore[u] + stepCost;
      if (ng < gScore[v]) {
        gScore[v] = ng;
        parent[v] = u;
        const h = Math.abs(tx - cx) + Math.abs(ty - nyp);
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

function nxiEqualsTarget(xi: number, yi: number, txi: number, tyi: number): boolean {
  return xi === txi && yi === tyi;
}

function buildOrthogonalPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  wireIdx = 0,
  allNodes: CanvasNode[] = [],
  autoRoute = true
): string {
  const rx1 = Math.round(x1);
  const ry1 = Math.round(y1);
  const rx2 = Math.round(x2);
  const ry2 = Math.round(y2);

  if (allNodes.length === 0) {
    const midX = Math.round((rx1 + rx2) / 2);
    return ptsToPath([
      [rx1, ry1],
      [midX, ry1],
      [midX, ry2],
      [rx2, ry2],
    ]);
  }

  const buildPaddedRects = (pad: number): NodeRect[] =>
    allNodes.map((n) => ({
      id: n.id,
      x1: Math.round(n.x - pad),
      y1: Math.round(n.y - pad),
      x2: Math.round(n.x + NODE_WIDTH + pad),
      y2: Math.round(n.y + getNodeHeight(n, getIpBlock(n.blockId)) + pad),
    }));

  // Try strict clearance (12px) first, then tighter (3px) if user dragged blocks very close
  for (const pad of [NODE_CLEARANCE, 3, 1]) {
    const obstacles = buildPaddedRects(pad);
    const sx = rx1 + pad;
    const tx = rx2 - pad;

    // Exclude any obstacle that physically overlaps the exact port exit/entry stem
    const activeObstacles = obstacles.filter(
      (r) => !isPointInsideRect(sx, ry1, r) && !isPointInsideRect(tx, ry2, r)
    );

    const routed = runHananAStar(sx, ry1, tx, ry2, activeObstacles, wireIdx, autoRoute);
    if (routed && routed.length > 0) {
      return ptsToPath([[rx1, ry1], ...routed, [rx2, ry2]]);
    }
  }

  // Absolute fallback around outer bounding box of all nodes (guaranteed clear of all nodes)
  const rects = buildPaddedRects(NODE_CLEARANCE);
  const topY = Math.min(...rects.map((r) => r.y1), ry1, ry2) - 18 - (wireIdx % 5) * 6;
  const exitX = rx1 + 14;
  const enterX = rx2 - 14;
  return ptsToPath([
    [rx1, ry1],
    [exitX, ry1],
    [exitX, topY],
    [enterX, topY],
    [enterX, ry2],
    [rx2, ry2],
  ]);
}

function computeTidyDagLayout(nodes: CanvasNode[], wires: CanvasWire[]): CanvasNode[] {
  if (nodes.length === 0) return nodes;

  const rank = new Map<string, number>();
  nodes.forEach((n) => rank.set(n.id, 0));

  // Longest-path rank assignment along DAG edges
  for (let pass = 0; pass < nodes.length; pass++) {
    let changed = false;
    for (const w of wires) {
      const sr = rank.get(w.sourceNodeId);
      const tr = rank.get(w.targetNodeId);
      if (sr !== undefined && tr !== undefined && tr < sr + 1) {
        rank.set(w.targetNodeId, Math.min(nodes.length - 1, sr + 1));
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Group nodes by topological column
  const columns = new Map<number, CanvasNode[]>();
  for (const n of nodes) {
    const r = rank.get(n.id) ?? 0;
    const list = columns.get(r) || [];
    list.push(n);
    columns.set(r, list);
  }

  const sortedRanks = Array.from(columns.keys()).sort((a, b) => a - b);
  const placedY = new Map<string, number>();
  const colStep = NODE_WIDTH + 104; // 400px exact step (20px grid aligned)
  const rowGap = 48;

  const resultMap = new Map<string, CanvasNode>();

  for (const colIdx of sortedRanks) {
    const colNodes = columns.get(colIdx) || [];
    // Barycenter sort using upstream neighbor Y positions to minimize wire crossings
    colNodes.sort((a, b) => {
      const getBary = (node: CanvasNode) => {
        const upWires = wires.filter((w) => w.targetNodeId === node.id && placedY.has(w.sourceNodeId));
        if (upWires.length === 0) return node.y;
        const sum = upWires.reduce((acc, w) => acc + (placedY.get(w.sourceNodeId) ?? node.y), 0);
        return sum / upWires.length;
      };
      return getBary(a) - getBary(b);
    });

    let curY = 60;
    for (const n of colNodes) {
      const def = getIpBlock(n.blockId);
      const h = getNodeHeight(n, def);
      const snappedX = Math.round((40 + colIdx * colStep) / 20) * 20;
      const snappedY = Math.round(curY / 20) * 20;
      placedY.set(n.id, snappedY + h / 2);
      resultMap.set(n.id, { ...n, x: snappedX, y: snappedY });
      curY = snappedY + h + rowGap;
    }
  }

  return nodes.map((n) => resultMap.get(n.id) || n);
}

export const CanvasWorkspaceView: React.FC<CanvasWorkspaceViewProps> = ({
  project,
  customIpBlocks = [],
  onSaveCustomIp,
  onUpdateProject,
}) => {
  const [zoom, setZoom] = useState(0.85);
  const [pan, setPan] = useState({ x: 24, y: 20 });
  const [viewportSize, setViewportSize] = useState({ width: 1120, height: 560 });
  const [tool, setTool] = useState<'select' | 'pan'>('select');
  const [autoRoute, setAutoRoute] = useState(true);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [inspectedNodeId, setInspectedNodeId] = useState<string | null>(null);
  const [selectedWireId, setSelectedWireId] = useState<string | null>(null);
  const [drawerMode, setDrawerMode] = useState<'collapsed' | 'compact' | 'expanded'>('compact');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [showTopRtlModal, setShowTopRtlModal] = useState(false);
  const [inspectorWidth, setInspectorWidth] = useState(340);
  const [showRtlFullscreen, setShowRtlFullscreen] = useState(false);
  const [copiedRtl, setCopiedRtl] = useState(false);
  const [safetyWarning, setSafetyWarning] = useState<string | null>(null);
  const [customIpModalOpen, setCustomIpModalOpen] = useState(false);
  const [customIpPrefill, setCustomIpPrefill] = useState<string | undefined>(undefined);

  // Undo / Redo history for nodes & wires
  const [history, setHistory] = useState<Array<{ nodes: CanvasNode[]; wires: CanvasWire[] }>>([]);
  const [redoStack, setRedoStack] = useState<Array<{ nodes: CanvasNode[]; wires: CanvasWire[] }>>([]);

  // Dragging node or panning state
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    mode: 'node' | 'pan' | null;
    nodeId?: string;
    startMouseX: number;
    startMouseY: number;
    startX: number;
    startY: number;
  }>({ mode: null, startMouseX: 0, startMouseY: 0, startX: 0, startY: 0 });

  // Active wire drawing
  const [pendingWire, setPendingWire] = useState<{
    nodeId: string;
    portId: string;
    direction: 'input' | 'output';
    x: number;
    y: number;
  } | null>(null);
  const [mouseWorld, setMouseWorld] = useState({ x: 0, y: 0 });

  const startResizeInspector = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = inspectorWidth;
    const onMove = (moveEvt: MouseEvent) => {
      const delta = startX - moveEvt.clientX;
      setInspectorWidth(Math.max(300, Math.min(760, startW + delta)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showRtlFullscreen) setShowRtlFullscreen(false);
        else if (showTopRtlModal) setShowTopRtlModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showRtlFullscreen, showTopRtlModal]);

  const handleCopyCode = (code: string) => {
    navigator.clipboard?.writeText(code);
    setCopiedRtl(true);
    window.setTimeout(() => setCopiedRtl(false), 1600);
  };

  const pushHistorySnapshot = useCallback(() => {
    setHistory((h) => [...h.slice(-24), { nodes: project.nodes, wires: project.wires }]);
    setRedoStack([]);
  }, [project.nodes, project.wires]);

  const handleUndo = () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setRedoStack((r) => [...r, { nodes: project.nodes, wires: project.wires }]);
    setHistory((h) => h.slice(0, -1));
    onUpdateProject((p) => ({ ...p, nodes: prev.nodes, wires: prev.wires }), 'Undo schematic change.');
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setHistory((h) => [...h, { nodes: project.nodes, wires: project.wires }]);
    setRedoStack((r) => r.slice(0, -1));
    onUpdateProject((p) => ({ ...p, nodes: next.nodes, wires: next.wires }), 'Redo schematic change.');
  };

  const fitNodesToCanvas = useCallback((nodesToFit: CanvasNode[]) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    const vw = rect?.width || 1120;
    const vh = rect?.height || 560;
    setViewportSize({ width: vw, height: vh });

    if (nodesToFit.length === 0) {
      setZoom(0.9);
      setPan({ x: 24, y: 20 });
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of nodesToFit) {
      const h = getNodeHeight(n, getIpBlock(n.blockId, customIpBlocks));
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + NODE_WIDTH);
      maxY = Math.max(maxY, n.y + h);
    }

    const contentW = Math.max(200, maxX - minX);
    const contentH = Math.max(160, maxY - minY);
    const pad = 56;
    const scaleX = (vw - pad * 2) / contentW;
    const scaleY = (vh - pad * 2) / contentH;
    const nextZoom = Math.max(0.35, Math.min(1.15, Number(Math.min(scaleX, scaleY).toFixed(3))));
    const nextPanX = (vw - contentW * nextZoom) / 2 - minX * nextZoom;
    const nextPanY = (vh - contentH * nextZoom) / 2 - minY * nextZoom;

    setZoom(nextZoom);
    setPan({ x: nextPanX, y: nextPanY });
  }, []);

  // Track canvas container resize and auto-fit when project changes
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const updateSize = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setViewportSize({ width: r.width, height: r.height });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setSelectedNodeId(null);
    setInspectedNodeId(null);
    setSelectedWireId(null);
    setShowRtlFullscreen(false);
    const t = window.setTimeout(() => {
      fitNodesToCanvas(project.nodes);
    }, 40);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  const handleAutoLayoutAndFit = () => {
    pushHistorySnapshot();
    const tidied = computeTidyDagLayout(project.nodes, project.wires);
    setAutoRoute(true);
    onUpdateProject(
      (p) => ({ ...p, nodes: tidied }),
      'Auto-arranged blocks & routed wiring cleanly to fit page.'
    );
    window.requestAnimationFrame(() => fitNodesToCanvas(tidied));
  };

  const clientToWorld = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const zoomPanRef = useRef({ zoom, pan });
  zoomPanRef.current = { zoom, pan };

  // Non-passive native wheel listener for smooth cursor-centered zoom without browser passive warnings
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('[data-minimap="true"]')) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const { zoom: curZoom, pan: curPan } = zoomPanRef.current;
      const zoomFactor = e.deltaY < 0 ? 1.1 : 0.91;
      const nextZoom = Math.max(0.3, Math.min(2.2, Number((curZoom * zoomFactor).toFixed(3))));
      const worldX = (mouseX - curPan.x) / curZoom;
      const worldY = (mouseY - curPan.y) / curZoom;
      setPan({
        x: mouseX - worldX * nextZoom,
        y: mouseY - worldY * nextZoom,
      });
      setZoom(nextZoom);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Direct drag-to-pan on empty canvas (no toolbar switch required) or middle-mouse anywhere
  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const isEmptyCanvas =
      e.target === e.currentTarget || target.dataset.canvasBg === 'true';

    if (e.button === 1 || isEmptyCanvas || tool === 'pan') {
      if (e.button === 0 && isEmptyCanvas) {
        setSelectedNodeId(null);
        setSelectedWireId(null);
        if (pendingWire) setPendingWire(null);
      }
      dragStateRef.current = {
        mode: 'pan',
        startMouseX: e.clientX,
        startMouseY: e.clientY,
        startX: pan.x,
        startY: pan.y,
      };
    }
  };

  const handleNodeMouseDown = (e: React.MouseEvent, node: CanvasNode) => {
    if (e.button === 1) return; // Allow middle-mouse pan over blocks
    e.stopPropagation();
    if (tool === 'pan') {
      dragStateRef.current = {
        mode: 'pan',
        startMouseX: e.clientX,
        startMouseY: e.clientY,
        startX: pan.x,
        startY: pan.y,
      };
      return;
    }
    setSelectedNodeId(node.id);
    setSelectedWireId(null);
    pushHistorySnapshot();
    dragStateRef.current = {
      mode: 'node',
      nodeId: node.id,
      startMouseX: e.clientX,
      startMouseY: e.clientY,
      startX: node.x,
      startY: node.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const world = clientToWorld(e.clientX, e.clientY);
    setMouseWorld(world);

    const ds = dragStateRef.current;
    if (!ds.mode) return;

    if (ds.mode === 'pan') {
      setPan({
        x: ds.startX + (e.clientX - ds.startMouseX),
        y: ds.startY + (e.clientY - ds.startMouseY),
      });
    } else if (ds.mode === 'node' && ds.nodeId) {
      const dx = (e.clientX - ds.startMouseX) / zoom;
      const dy = (e.clientY - ds.startMouseY) / zoom;
      const snappedX = Math.round((ds.startX + dx) / 20) * 20;
      const snappedY = Math.round((ds.startY + dy) / 20) * 20;
      onUpdateProject((p) => ({
        ...p,
        nodes: p.nodes.map((n) =>
          n.id === ds.nodeId ? { ...n, x: Math.max(0, snappedX), y: Math.max(0, snappedY) } : n
        ),
      }));
    }
  };

  const handleMouseUp = () => {
    dragStateRef.current.mode = null;
  };

  const handlePortClick = (
    e: React.MouseEvent,
    node: CanvasNode,
    portId: string,
    direction: 'input' | 'output'
  ) => {
    e.stopPropagation();
    const def = getIpBlock(node.blockId);
    const pos = getPortPosition(node, def, portId);

    if (!pendingWire) {
      // Colorlight 5A-75E Safety Enforcement on HUB75 output-only headers
      if (def?.outputOnlyBuffer && direction === 'output' && !project.hub75BufferBypassed) {
        setSafetyWarning(
          'Colorlight 5A-75E Hardware Safety: HUB75 J1-J8 pins are Output-Only via 74HC245 buffers. Toggle "74HC245 Bypassed" in Board Pin Planner to override.'
        );
        return;
      }
      setSafetyWarning(null);
      setPendingWire({ nodeId: node.id, portId, direction, x: pos.x, y: pos.y });
      return;
    }

    if (pendingWire.nodeId === node.id) {
      setPendingWire(null);
      return;
    }

    if (pendingWire.direction === direction) {
      setSafetyWarning(`Port direction mismatch: Connect an output port to an input port.`);
      setPendingWire(null);
      return;
    }

    const src =
      pendingWire.direction === 'output'
        ? { nodeId: pendingWire.nodeId, portId: pendingWire.portId }
        : { nodeId: node.id, portId };
    const tgt =
      pendingWire.direction === 'input'
        ? { nodeId: pendingWire.nodeId, portId: pendingWire.portId }
        : { nodeId: node.id, portId };

    // Port type & width check
    const srcNode = project.nodes.find((n) => n.id === src.nodeId);
    const tgtNode = project.nodes.find((n) => n.id === tgt.nodeId);
    const srcDef = srcNode ? getIpBlock(srcNode.blockId, customIpBlocks) : undefined;
    const tgtDef = tgtNode ? getIpBlock(tgtNode.blockId, customIpBlocks) : undefined;
    const srcPorts = srcNode ? getNodeEffectivePorts(srcNode, srcDef) : [];
    const tgtPorts = tgtNode ? getNodeEffectivePorts(tgtNode, tgtDef) : [];
    const srcPort = srcPorts.find((p) => p.id === src.portId);
    const tgtPort = tgtPorts.find((p) => p.id === tgt.portId);

    if (tgtDef?.outputOnlyBuffer && !project.hub75BufferBypassed && srcPort?.type === 'clock' && tgtPort?.type !== 'hub75') {
      setSafetyWarning(
        'HUB75 74HC245 Safety Guard: Connect HUB75 RGB/Sync signals or disable buffer protection in Board Pin Planner.'
      );
      setPendingWire(null);
      return;
    }

    if (srcPort && tgtPort && srcPort.width !== tgtPort.width && srcPort.width > 1 && tgtPort.width > 1) {
      setSafetyWarning(
        `Bus width mismatch: ${srcPort.name} (${srcPort.width}-bit) cannot drive ${tgtPort.name} (${tgtPort.width}-bit).`
      );
      setPendingWire(null);
      return;
    }

    pushHistorySnapshot();
    const newWire: CanvasWire = {
      id: `w_${Date.now()}`,
      sourceNodeId: src.nodeId,
      sourcePortId: src.portId,
      targetNodeId: tgt.nodeId,
      targetPortId: tgt.portId,
    };
    onUpdateProject(
      (p) => ({ ...p, wires: [...p.wires, newWire] }),
      `Wired ${srcNode?.instanceName}.${src.portId} -> ${tgtNode?.instanceName}.${tgt.portId}`
    );
    setSafetyWarning(null);
    setPendingWire(null);
  };

  const addBlockAt = (block: IpBlockDefinition, x: number, y: number) => {
    pushHistorySnapshot();
    const count = project.nodes.filter((n) => n.blockId === block.id).length + 1;
    const paramDefaults: Record<string, string | number | boolean> = {};
    block.parameters.forEach((p) => {
      paramDefaults[p.name] = p.defaultValue;
    });
    const newNode: CanvasNode = {
      id: `node_${Date.now()}`,
      blockId: block.id,
      instanceName: `${block.id}_${count}`,
      x: Math.round(x / 20) * 20,
      y: Math.round(y / 20) * 20,
      parameterValues: paramDefaults,
    };
    onUpdateProject(
      (p) => ({ ...p, nodes: [...p.nodes, newNode] }),
      `Added IP block '${block.title}' to canvas.`
    );
    setSelectedNodeId(newNode.id);
  };

  const handleDropOnCanvas = (e: React.DragEvent) => {
    e.preventDefault();
    const blockId = e.dataTransfer.getData('application/ecp5-block');
    if (!blockId) return;
    const def = getIpBlock(blockId);
    if (!def) return;
    const world = clientToWorld(e.clientX, e.clientY);
    addBlockAt(def, Math.max(40, world.x - NODE_WIDTH / 2), Math.max(40, world.y - 40));
  };

  const deleteSelectedNode = (nodeId: string) => {
    pushHistorySnapshot();
    onUpdateProject(
      (p) => ({
        ...p,
        nodes: p.nodes.filter((n) => n.id !== nodeId),
        wires: p.wires.filter((w) => w.sourceNodeId !== nodeId && w.targetNodeId !== nodeId),
      }),
      'Removed IP block and connected nets.'
    );
    if (selectedNodeId === nodeId) setSelectedNodeId(null);
    if (inspectedNodeId === nodeId) {
      setInspectedNodeId(null);
      setShowRtlFullscreen(false);
    }
  };

  const deleteSelectedWire = (wireId: string) => {
    pushHistorySnapshot();
    onUpdateProject(
      (p) => ({ ...p, wires: p.wires.filter((w) => w.id !== wireId) }),
      'Removed schematic net.'
    );
    setSelectedWireId(null);
  };

  const inspectedNode = useMemo(
    () => project.nodes.find((n) => n.id === inspectedNodeId) || null,
    [project.nodes, inspectedNodeId]
  );
  const inspectedNodeDef = inspectedNode ? getIpBlock(inspectedNode.blockId, customIpBlocks) : undefined;

  const catalogQuickBlocks = useMemo(() => {
    const allAvailable = getAllCatalogBlocks();
    const customOnly = customIpBlocks.map((b) => ({ ...b, isCustom: true }));
    const mergedMap = new Map<string, IpBlockDefinition>();
    for (const b of [...customOnly, ...allAvailable]) {
      if (!mergedMap.has(b.id)) mergedMap.set(b.id, b);
    }
    const merged = Array.from(mergedMap.values());
    const priorityIds = [
      ...customOnly.map((b) => b.id),
      'ecppll',
      'dp16kd_bram_4k',
      'uart_rx_tx_fifo',
      'pwm_multichannel_4ch',
      'spi_master_fifo',
      'picorv32_riscv_cpu',
      'hub75_led_matrix_driver',
      'dds_nco_synth',
      'rmii_eth_mac',
      'tmds_encoder_hdmi',
    ];
    const prioritized = priorityIds
      .map((id) => merged.find((b) => b.id === id))
      .filter((b): b is IpBlockDefinition => Boolean(b));
    const rest = merged.filter((b) => !priorityIds.includes(b.id));
    const all = [...prioritized, ...rest];
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.name.toLowerCase().includes(q) ||
        b.subtitle.toLowerCase().includes(q)
    );
  }, [catalogSearch, customIpBlocks]);

  const topVerilog = useMemo(
    () => generateTopVerilog(project, customIpBlocks),
    [project, customIpBlocks]
  );

  const routedWires = useMemo(() => {
    return project.wires
      .map((wire, wireIdx) => {
        const srcNode = project.nodes.find((n) => n.id === wire.sourceNodeId);
        const tgtNode = project.nodes.find((n) => n.id === wire.targetNodeId);
        if (!srcNode || !tgtNode) return null;
        const srcDef = getIpBlock(srcNode.blockId, customIpBlocks);
        const tgtDef = getIpBlock(tgtNode.blockId, customIpBlocks);
        const p1 = getPortPosition(srcNode, srcDef, wire.sourcePortId);
        const p2 = getPortPosition(tgtNode, tgtDef, wire.targetPortId);
        const d = buildOrthogonalPath(
          p1.x,
          p1.y,
          p2.x,
          p2.y,
          wireIdx,
          project.nodes,
          autoRoute
        );
        const srcPort = getNodeEffectivePorts(srcNode, srcDef).find((p) => p.id === wire.sourcePortId);
        const isBus = (srcPort?.width || 1) > 1;
        return { wire, p1, p2, d, isBus };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [project.nodes, project.wires, autoRoute, customIpBlocks]);

  return (
    <div className="h-full flex flex-col bg-white overflow-hidden">
      {/* Canvas Sub-Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE0E4] bg-[#F8FAFC] px-4 py-1.5 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
            title="Zoom In (or Scroll Wheel Up)"
            className="rounded border border-transparent p-1.5 text-slate-600 hover:border-[#DCE0E4] hover:bg-white"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            onClick={() => setZoom((z) => Math.max(0.3, Number((z - 0.15).toFixed(2))))}
            title="Zoom Out (or Scroll Wheel Down)"
            className="rounded border border-transparent p-1.5 text-slate-600 hover:border-[#DCE0E4] hover:bg-white"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="px-1 font-mono text-[11px] text-slate-500 tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <button
            onClick={() => fitNodesToCanvas(project.nodes)}
            title="Fit Entire Schematic to Canvas"
            className="inline-flex items-center gap-1 rounded border border-[#DCE0E4] bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-50"
          >
            <Maximize className="w-3.5 h-3.5 text-[#00979D]" />
            Fit to Canvas
          </button>

          <div className="h-4 w-px bg-[#DCE0E4] mx-1" />

          <button
            onClick={() => setAutoRoute((r) => !r)}
            title="Toggle Obstacle-Avoiding Orthogonal Auto Routing"
            className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
              autoRoute
                ? 'border-[#00979D] bg-[#00979D]/10 text-[#007B80]'
                : 'border-[#DCE0E4] bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            Auto Route: {autoRoute ? 'ON' : 'OFF'}
          </button>

          <button
            onClick={handleAutoLayoutAndFit}
            title="Auto-arrange blocks to prevent overlaps, tidy wiring, and fit to page"
            className="inline-flex items-center gap-1.5 rounded bg-[#E47128] px-3 py-1 text-[11.5px] font-medium text-white hover:bg-[#cf611c] transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Tidy Layout &amp; Fit
          </button>

          <div className="h-4 w-px bg-[#DCE0E4] mx-1" />
          <button
            onClick={() => setTool('select')}
            title="Select / Move Block (Drag empty canvas to pan anytime)"
            className={`rounded p-1.5 transition-colors ${
              tool === 'select'
                ? 'bg-[#00979D]/15 text-[#00979D]'
                : 'text-slate-600 hover:bg-white'
            }`}
          >
            <MousePointer className="w-4 h-4" />
          </button>
          <button
            onClick={() => setTool('pan')}
            title="Pan Canvas Mode"
            className={`rounded p-1.5 transition-colors ${
              tool === 'pan'
                ? 'bg-[#00979D]/15 text-[#00979D]'
                : 'text-slate-600 hover:bg-white'
            }`}
          >
            <Hand className="w-4 h-4" />
          </button>
          <div className="h-4 w-px bg-[#DCE0E4] mx-1" />
          <button
            onClick={handleUndo}
            disabled={history.length === 0}
            title="Undo"
            className="rounded p-1.5 text-slate-600 hover:bg-white disabled:opacity-35"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            title="Redo"
            className="rounded p-1.5 text-slate-600 hover:bg-white disabled:opacity-35"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          {selectedNodeId && (
            <>
              <button
                onClick={() => setInspectedNodeId(selectedNodeId)}
                className="ml-2 inline-flex items-center gap-1 rounded border border-[#00979D]/40 bg-[#00979D]/10 px-2.5 py-1 text-xs font-medium text-[#007B80] hover:bg-[#00979D]/20"
              >
                <Code2 className="w-3.5 h-3.5" />
                Inspect Block
              </button>
              <button
                onClick={() => deleteSelectedNode(selectedNodeId)}
                className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Block
              </button>
            </>
          )}

          {selectedWireId && (
            <button
              onClick={() => deleteSelectedWire(selectedWireId)}
              className="ml-2 inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Wire
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <div className="hidden xl:flex items-center gap-1.5 text-[11.5px] font-medium text-slate-600">
            <ShieldCheck
              className={`w-4 h-4 ${
                project.hub75BufferBypassed ? 'text-amber-600' : 'text-[#00979D]'
              }`}
            />
            <span>
              HUB75 74HC245:{' '}
              {project.hub75BufferBypassed ? 'Bypassed (Direct I/O)' : 'Output-Only Guard Active'}
            </span>
          </div>

          <button
            onClick={() => setShowTopRtlModal(true)}
            className="inline-flex items-center gap-1.5 rounded border border-[#DCE0E4] bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <FileCode className="w-3.5 h-3.5 text-[#00979D]" />
            Generated Top RTL
          </button>
        </div>
      </div>

      {/* Safety / Wiring Alert Banner */}
      {safetyWarning && (
        <div className="flex items-center justify-between border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 shrink-0">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{safetyWarning}</span>
          </div>
          <button
            onClick={() => setSafetyWarning(null)}
            className="rounded p-0.5 hover:bg-amber-200/60"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Split: Schematic Canvas + Optional Right Parameter Inspector */}
      <div className="flex-1 flex min-h-0 relative">
        <div
          ref={canvasRef}
          onMouseDown={handleCanvasMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDropOnCanvas}
          className={`flex-1 engineering-grid relative overflow-hidden select-none ${
            tool === 'pan' ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
          }`}
        >
          {/* Transformed World */}
          <div
            data-canvas-bg="true"
            className="absolute top-0 left-0 w-[3000px] h-[2000px] origin-top-left"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            }}
          >
            {/* SVG Orthogonal Wire Layer */}
            <svg className="absolute top-0 left-0 w-[3000px] h-[2000px] pointer-events-none overflow-visible">
              {routedWires.map(({ wire, p1, p2, d, isBus }) => {
                const isSel = selectedWireId === wire.id;
                return (
                  <g key={wire.id} className="pointer-events-auto cursor-pointer">
                    <path
                      d={d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={12}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedWireId(wire.id);
                        setSelectedNodeId(null);
                      }}
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke={isSel ? '#00979D' : '#475569'}
                      strokeWidth={isBus ? 3.2 : 2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle cx={p1.x} cy={p1.y} r={2.5} fill={isSel ? '#00979D' : '#1E293B'} />
                    <circle cx={p2.x} cy={p2.y} r={2.5} fill={isSel ? '#00979D' : '#1E293B'} />
                  </g>
                );
              })}

              {/* Pending active wire preview */}
              {pendingWire && (
                <path
                  d={buildOrthogonalPath(
                    pendingWire.x,
                    pendingWire.y,
                    mouseWorld.x,
                    mouseWorld.y,
                    0,
                    [],
                    false
                  )}
                  fill="none"
                  stroke="#00979D"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                />
              )}
            </svg>

            {/* Schematic IP Nodes */}
            {project.nodes.map((node) => {
              const def = getIpBlock(node.blockId, customIpBlocks);
              if (!def) return null;
              const palette = THEME_BLOCK_COLORS[node.colorThemeOverride || def.colorTheme];
              const effectivePorts = getNodeEffectivePorts(node, def);
              const inputs = effectivePorts.filter((p) => p.direction === 'input');
              const outputs = effectivePorts.filter((p) => p.direction !== 'input');
              const isSelected = selectedNodeId === node.id;
              const nodeH = getNodeHeight(node, def);

              return (
                <div
                  key={node.id}
                  onMouseDown={(e) => handleNodeMouseDown(e, node)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setSelectedNodeId(node.id);
                    setInspectedNodeId(node.id);
                  }}
                  style={{
                    left: node.x,
                    top: node.y,
                    width: NODE_WIDTH,
                    height: nodeH,
                    backgroundColor: palette.bg,
                    borderColor: isSelected ? '#0F172A' : palette.border,
                    color: palette.text,
                  }}
                  className={`box-border absolute rounded-md border shadow-md transition-shadow ${
                    isSelected ? 'ring-2 ring-[#00979D] shadow-lg z-20' : 'z-10'
                  }`}
                >
                  {/* Node Header (exact HEADER_HEIGHT box-border) */}
                  <div
                    className="box-border px-3 flex flex-col justify-center border-b border-black/15"
                    style={{ height: HEADER_HEIGHT }}
                  >
                    <div className="text-[12.5px] font-bold leading-tight truncate">
                      {node.titleOverride || def.title}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10px] opacity-80 leading-tight mt-0.5">
                      <span className="font-mono truncate">{node.instanceName}</span>
                      {def.outputOnlyBuffer && (
                        <span className="shrink-0 font-medium">
                          {project.hub75BufferBypassed ? '[Bypassed]' : '[Out-Only · 74HC245]'}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Node Ports (strictly top-aligned with BODY_PADDING_Y) + Centered Hardware SVG Symbol */}
                  <div
                    className="relative flex items-start justify-between"
                    style={{
                      paddingTop: BODY_PADDING_Y,
                      paddingBottom: BODY_PADDING_Y,
                      minHeight: nodeH - HEADER_HEIGHT - 2,
                    }}
                  >
                    {/* Left Input Ports */}
                    <div className="flex flex-col flex-1 min-w-0">
                      {inputs.map((port) => {
                        const isPendingSource =
                          pendingWire?.nodeId === node.id && pendingWire?.portId === port.id;
                        return (
                          <div
                            key={port.id}
                            style={{ height: PORT_ROW_HEIGHT }}
                            className="flex items-center relative pl-3 pr-1"
                          >
                            <button
                              type="button"
                              onMouseDown={(e) => e.stopPropagation()}
                              onDoubleClick={(e) => e.stopPropagation()}
                              onClick={(e) => handlePortClick(e, node, port.id, 'input')}
                              title={`Input: ${port.name} (${port.width}-bit ${port.type})`}
                              className={`absolute -left-[7px] top-1/2 -translate-y-1/2 w-3 h-3 rounded-[2px] border border-slate-800 transition-transform hover:scale-125 ${
                                isPendingSource ? 'ring-2 ring-[#00979D]' : ''
                              }`}
                              style={{
                                backgroundColor: isPendingSource ? '#00979D' : palette.portBg,
                              }}
                            />
                            <span className="font-mono text-[10.5px] leading-none truncate">
                              {port.name}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {/* Center Symbol */}
                    <div className="self-center flex items-center justify-center px-1 opacity-90 pointer-events-none shrink-0">
                      <HardwareSymbol
                        symbolKey={node.symbolKeyOverride || def.symbolKey}
                        stroke={palette.text}
                        className="w-8 h-8"
                      />
                    </div>

                    {/* Right Output Ports */}
                    <div className="flex flex-col items-end flex-1 min-w-0">
                      {outputs.map((port) => {
                        const isPendingSource =
                          pendingWire?.nodeId === node.id && pendingWire?.portId === port.id;
                        return (
                          <div
                            key={port.id}
                            style={{ height: PORT_ROW_HEIGHT }}
                            className="flex items-center justify-end relative pr-3 pl-1 w-full"
                          >
                            <span className="font-mono text-[10.5px] leading-none truncate text-right">
                              {port.name}
                            </span>
                            <button
                              type="button"
                              onMouseDown={(e) => e.stopPropagation()}
                              onDoubleClick={(e) => e.stopPropagation()}
                              onClick={(e) => handlePortClick(e, node, port.id, 'output')}
                              title={`Output: ${port.name} (${port.width}-bit ${port.type})`}
                              className={`absolute -right-[7px] top-1/2 -translate-y-1/2 w-3 h-3 rounded-[2px] border border-slate-800 transition-transform hover:scale-125 ${
                                isPendingSource ? 'ring-2 ring-[#00979D]' : ''
                              }`}
                              style={{
                                backgroundColor: isPendingSource ? '#00979D' : palette.portBg,
                              }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Compact Headerless 2D Canvas Mini-Map in Bottom-Left Corner */}
          <div
            data-minimap="true"
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute bottom-2.5 left-2.5 z-30 rounded border border-[#CBD5E1] bg-white/90 shadow-sm overflow-hidden"
          >
            {(() => {
              const mapW = 148;
              const mapH = 86;
              const vpWorldX = -pan.x / zoom;
              const vpWorldY = -pan.y / zoom;
              const vpWorldW = viewportSize.width / zoom;
              const vpWorldH = viewportSize.height / zoom;

              let minX = Math.min(0, vpWorldX);
              let minY = Math.min(0, vpWorldY);
              let maxX = Math.max(1500, vpWorldX + vpWorldW);
              let maxY = Math.max(700, vpWorldY + vpWorldH);

              for (const n of project.nodes) {
                const h = getNodeHeight(n, getIpBlock(n.blockId, customIpBlocks));
                minX = Math.min(minX, n.x - 40);
                minY = Math.min(minY, n.y - 40);
                maxX = Math.max(maxX, n.x + NODE_WIDTH + 40);
                maxY = Math.max(maxY, n.y + h + 40);
              }

              const spanW = Math.max(400, maxX - minX);
              const spanH = Math.max(300, maxY - minY);
              const scale = Math.min((mapW - 10) / spanW, (mapH - 10) / spanH);
              const offX = (mapW - spanW * scale) / 2 - minX * scale;
              const offY = (mapH - spanH * scale) / 2 - minY * scale;

              const jumpToMapPoint = (evt: React.MouseEvent<SVGSVGElement>) => {
                const rect = evt.currentTarget.getBoundingClientRect();
                const mx = evt.clientX - rect.left;
                const my = evt.clientY - rect.top;
                const targetWorldX = (mx - offX) / scale;
                const targetWorldY = (my - offY) / scale;
                setPan({
                  x: viewportSize.width / 2 - targetWorldX * zoom,
                  y: viewportSize.height / 2 - targetWorldY * zoom,
                });
              };

              return (
                <svg
                  width={mapW}
                  height={mapH}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    jumpToMapPoint(e);
                  }}
                  onMouseMove={(e) => {
                    if (e.buttons === 1) jumpToMapPoint(e);
                  }}
                  className="block cursor-crosshair bg-[#FAFBFD]/90"
                >
                  {/* Mini Wires */}
                  {routedWires.map(({ wire, d }) => (
                    <path
                      key={wire.id}
                      d={d}
                      transform={`translate(${offX}, ${offY}) scale(${scale})`}
                      fill="none"
                      stroke="#94A3B8"
                      strokeWidth={1 / Math.max(0.05, scale)}
                    />
                  ))}

                  {/* Mini Nodes */}
                  {project.nodes.map((n) => {
                    const def = getIpBlock(n.blockId, customIpBlocks);
                    const h = getNodeHeight(n, def);
                    const theme = n.colorThemeOverride || def?.colorTheme;
                    const color = theme ? THEME_BLOCK_COLORS[theme].bg : '#64748B';
                    return (
                      <rect
                        key={n.id}
                        x={n.x * scale + offX}
                        y={n.y * scale + offY}
                        width={Math.max(4, NODE_WIDTH * scale)}
                        height={Math.max(3, h * scale)}
                        rx={1.5}
                        fill={color}
                        stroke={selectedNodeId === n.id ? '#0F172A' : 'none'}
                        strokeWidth={1}
                      />
                    );
                  })}

                  {/* Active Viewport Rectangle */}
                  <rect
                    x={vpWorldX * scale + offX}
                    y={vpWorldY * scale + offY}
                    width={Math.max(8, vpWorldW * scale)}
                    height={Math.max(6, vpWorldH * scale)}
                    fill="rgba(0, 151, 157, 0.14)"
                    stroke="#00979D"
                    strokeWidth={1.25}
                    rx={1.5}
                  />
                </svg>
              );
            })()}
          </div>

          {/* Floating hint */}
          <div className="absolute bottom-3 right-3 rounded bg-white/90 border border-[#DCE0E4] px-2.5 py-1 text-[11px] text-slate-500 pointer-events-none hidden md:block">
            Scroll to zoom · Drag canvas to pan · Double-click block for details
          </div>
        </div>

        {/* Right Verilog Parameter & Code Inspector Drawer (Double-Click Block to Open) */}
        {inspectedNode && inspectedNodeDef && (
          <aside
            style={{ width: inspectorWidth }}
            className="relative border-l border-[#DCE0E4] bg-white flex flex-col shrink-0 overflow-hidden transition-[width] duration-150 ease-out"
          >
            {/* Drag Resize Handle */}
            <div
              onMouseDown={startResizeInspector}
              title="Drag to resize detail panel"
              className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-[#00979D]/35 active:bg-[#00979D]/55 z-10 transition-colors"
            />

            <div className="flex items-center justify-between border-b border-[#DCE0E4] bg-[#F4F6F7] px-4 py-2.5 gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-800 truncate">
                  {inspectedNodeDef.title}
                </div>
                <div className="font-mono text-[11px] text-slate-500 truncate">
                  {inspectedNodeDef.id}.v
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setInspectorWidth((w) => (w >= 480 ? 340 : 580))}
                  title={inspectorWidth >= 480 ? 'Collapse Side Panel' : 'Expand Side Panel Width'}
                  className="inline-flex items-center gap-1 rounded border border-[#DCE0E4] bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 hover:text-[#00979D]"
                >
                  {inspectorWidth >= 480 ? (
                    <>
                      <Minimize2 className="w-3.5 h-3.5" />
                      <span>Compact</span>
                    </>
                  ) : (
                    <>
                      <PanelRightOpen className="w-3.5 h-3.5" />
                      <span>Expand</span>
                    </>
                  )}
                </button>
                <button
                  onClick={() => deleteSelectedNode(inspectedNode.id)}
                  title="Delete Block"
                  className="rounded p-1 text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  onClick={() => {
                    setShowRtlFullscreen(false);
                    setInspectedNodeId(null);
                  }}
                  title="Close Panel"
                  className="rounded p-1 text-slate-500 hover:bg-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Instance Name
                </label>
                <input
                  type="text"
                  value={inspectedNode.instanceName}
                  onChange={(e) => {
                    const val = e.target.value;
                    onUpdateProject((p) => ({
                      ...p,
                      nodes: p.nodes.map((n) =>
                        n.id === inspectedNode.id ? { ...n, instanceName: val } : n
                      ),
                    }));
                  }}
                  className="w-full rounded border border-[#DCE0E4] px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-[#00979D] focus:outline-none"
                />
              </div>

              {inspectedNodeDef.parameters.length > 0 && (
                <div className="space-y-2.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Verilog Parameters
                  </div>
                  {inspectedNodeDef.parameters.map((param) => {
                    const curVal =
                      inspectedNode.parameterValues[param.name] ?? param.defaultValue;
                    return (
                      <div key={param.name} className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-mono text-[11.5px] font-medium text-slate-800">
                            {param.name}
                          </span>
                          <span className="text-[10px] text-slate-400">{param.type}</span>
                        </div>
                        {param.type === 'boolean' ? (
                          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(curVal)}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                onUpdateProject((p) => ({
                                  ...p,
                                  nodes: p.nodes.map((n) =>
                                    n.id === inspectedNode.id
                                      ? {
                                          ...n,
                                          parameterValues: {
                                            ...n.parameterValues,
                                            [param.name]: checked,
                                          },
                                        }
                                      : n
                                  ),
                                }));
                              }}
                              className="accent-[#00979D]"
                            />
                            <span>{Boolean(curVal) ? 'Enabled (1)' : 'Disabled (0)'}</span>
                          </label>
                        ) : param.options ? (
                          <select
                            value={String(curVal)}
                            onChange={(e) => {
                              const val = e.target.value;
                              onUpdateProject((p) => ({
                                ...p,
                                nodes: p.nodes.map((n) =>
                                  n.id === inspectedNode.id
                                    ? {
                                        ...n,
                                        parameterValues: { ...n.parameterValues, [param.name]: val },
                                      }
                                    : n
                                ),
                              }));
                            }}
                            className="w-full rounded border border-[#DCE0E4] bg-white px-2 py-1 font-mono text-xs"
                          >
                            {param.options.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type={param.type === 'number' ? 'number' : 'text'}
                            value={String(curVal)}
                            onChange={(e) => {
                              const val =
                                param.type === 'number' ? Number(e.target.value) : e.target.value;
                              onUpdateProject((p) => ({
                                ...p,
                                nodes: p.nodes.map((n) =>
                                  n.id === inspectedNode.id
                                    ? {
                                        ...n,
                                        parameterValues: { ...n.parameterValues, [param.name]: val },
                                      }
                                    : n
                                ),
                              }));
                            }}
                            className="w-full rounded border border-[#DCE0E4] bg-white px-2 py-1 font-mono text-xs"
                          />
                        )}
                        <p className="mt-1 text-[10.5px] text-slate-500">{param.description}</p>

                        {param.type === 'memfile' && (
                          <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#DCE0E4] bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50">
                            <Upload className="w-3 h-3 text-[#00979D]" />
                            Attach .mem / .hex File
                            <input
                              type="file"
                              accept=".mem,.hex,.txt"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                const reader = new FileReader();
                                reader.onload = () => {
                                  onUpdateProject(
                                    (p) => ({
                                      ...p,
                                      nodes: p.nodes.map((n) =>
                                        n.id === inspectedNode.id
                                          ? {
                                              ...n,
                                              parameterValues: {
                                                ...n.parameterValues,
                                                [param.name]: file.name,
                                              },
                                              memInitData: String(reader.result || ''),
                                            }
                                          : n
                                      ),
                                    }),
                                    `Attached initialization image '${file.name}' to ${inspectedNode.instanceName}.`
                                  );
                                };
                                reader.readAsText(file);
                              }}
                            />
                          </label>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Module Verilog Code with Syntax Highlighting & Full-Screen Mode */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-1.5">
                    <Code2 className="w-3.5 h-3.5 text-[#00979D]" />
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                      Module Verilog RTL
                    </span>
                  </div>
                  <div className="flex items-center gap-1 flex-wrap">
                    {onSaveCustomIp && !CONNECTOR_BLOCK_IDS.has(inspectedNodeDef.id) && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomIpPrefill(
                            inspectedNode.customVerilog ?? inspectedNodeDef.verilogModule
                          );
                          setCustomIpModalOpen(true);
                        }}
                        title="Save this Verilog module as a reusable Custom IP Block in SQLite"
                        className="inline-flex items-center gap-1 rounded border border-[#E47128]/40 bg-[#E47128]/10 px-2 py-0.5 text-[10.5px] font-medium text-[#C65D1B] hover:bg-[#E47128]/20"
                      >
                        <BookmarkPlus className="w-3 h-3" />
                        <span>Save Custom IP</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyCode(inspectedNode.customVerilog ?? inspectedNodeDef.verilogModule)
                      }
                      title="Copy Module Verilog"
                      className="inline-flex items-center gap-1 rounded border border-[#DCE0E4] bg-white px-2 py-0.5 text-[10.5px] font-medium text-slate-600 hover:bg-slate-50"
                    >
                      {copiedRtl ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRtlFullscreen(true)}
                      title="Expand Module Verilog RTL to Full Screen"
                      className="inline-flex items-center gap-1 rounded border border-[#00979D]/40 bg-[#00979D]/10 px-2 py-0.5 text-[10.5px] font-medium text-[#007B80] hover:bg-[#00979D]/20"
                    >
                      <Maximize2 className="w-3 h-3" />
                      <span>Full Screen</span>
                    </button>
                  </div>
                </div>
                <VerilogCodeEditor
                  value={inspectedNode.customVerilog ?? inspectedNodeDef.verilogModule}
                  onChange={(code) => {
                    onUpdateProject((p) => ({
                      ...p,
                      nodes: p.nodes.map((n) =>
                        n.id === inspectedNode.id ? { ...n, customVerilog: code } : n
                      ),
                    }));
                  }}
                  heightClassName={inspectorWidth >= 480 ? 'h-80' : 'h-60'}
                  fontSize="sm"
                />
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Expandable Vertical-Scrolling Bottom IP Blocks & Modules Catalog Dock */}
      <div className="border-t border-[#DCE0E4] bg-[#F4F6F7] shrink-0 flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-[#E2E8F0]">
          <button
            type="button"
            onClick={() =>
              setDrawerMode((m) => (m === 'collapsed' ? 'compact' : 'collapsed'))
            }
            className="flex items-center gap-2 text-[13px] font-semibold text-slate-800 hover:text-[#00979D] transition-colors"
          >
            {drawerMode === 'collapsed' ? (
              <ChevronUp className="w-4 h-4 text-slate-500" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500" />
            )}
            <span>IP Blocks &amp; Modules Catalog (Drag to Canvas or Click to Insert)</span>
            <span className="font-mono text-[11px] font-normal text-slate-500 tabular-nums">
              ({catalogQuickBlocks.length})
            </span>
          </button>

          <div className="flex items-center gap-2">
            {onSaveCustomIp && (
              <button
                type="button"
                onClick={() => {
                  setCustomIpPrefill(undefined);
                  setCustomIpModalOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded bg-[#E47128] px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-[#cf611c] transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Custom IP</span>
              </button>
            )}
            {drawerMode !== 'collapsed' && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Filter IP blocks..."
                  className="w-44 rounded border border-[#DCE0E4] bg-white pl-7 pr-2.5 py-1 text-[11.5px] text-slate-800 placeholder:text-slate-400 focus:border-[#00979D] focus:outline-none"
                />
              </div>
            )}

            <button
              type="button"
              onClick={() =>
                setDrawerMode((m) => (m === 'expanded' ? 'compact' : 'expanded'))
              }
              title={drawerMode === 'expanded' ? 'Restore Compact Dock' : 'Expand Dock Height'}
              className="inline-flex items-center gap-1 rounded border border-[#DCE0E4] bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              {drawerMode === 'expanded' ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5 text-[#00979D]" />
                  <span>Compact</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5 text-[#00979D]" />
                  <span>Expand Dock</span>
                </>
              )}
            </button>
          </div>
        </div>

        {drawerMode !== 'collapsed' && (
          <div
            className={`px-4 py-3 overflow-y-auto overflow-x-hidden transition-all ${
              drawerMode === 'expanded' ? 'max-h-[300px]' : 'max-h-[126px]'
            }`}
          >
            {catalogQuickBlocks.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                No IP blocks match &ldquo;{catalogSearch}&rdquo;.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10 gap-2">
                {catalogQuickBlocks.map((block) => {
                  const palette = THEME_BLOCK_COLORS[block.colorTheme];
                  return (
                    <div
                      key={block.id}
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData('application/ecp5-block', block.id)}
                      onClick={() =>
                        addBlockAt(
                          block,
                          360 + (project.nodes.length % 4) * 60,
                          140 + (project.nodes.length % 3) * 60
                        )
                      }
                      style={{
                        backgroundColor: palette.bg,
                        color: palette.text,
                        borderColor: palette.border,
                      }}
                      title={`${block.title} — ${block.subtitle}`}
                      className="h-[72px] rounded-md border shadow-xs cursor-grab active:cursor-grabbing flex flex-col items-center justify-center px-2 py-1.5 text-center hover:brightness-105 transition-all"
                    >
                      <HardwareSymbol
                        symbolKey={block.symbolKey}
                        stroke={palette.text}
                        className="w-6 h-6 mb-1 shrink-0"
                      />
                      <span className="text-[10.5px] font-medium leading-tight truncate w-full">
                        {block.title}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Full-Screen Module Verilog RTL Modal */}
      {showRtlFullscreen && inspectedNode && inspectedNodeDef && (
        <div className="fixed inset-0 z-50 flex flex-col bg-slate-950/75 p-2 sm:p-4">
          <div className="flex-1 flex flex-col rounded-lg border border-slate-700 bg-[#0F172A] shadow-2xl overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#1E293B] px-5 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <FileCode className="w-4 h-4 text-[#2DD4BF] shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-mono text-sm font-semibold text-slate-100 truncate">
                      {inspectedNodeDef.id}.v
                    </h3>
                    <span className="text-xs text-slate-400 truncate">
                      — {inspectedNodeDef.title} ({inspectedNode.instanceName})
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {inspectedNode.customVerilog !== undefined &&
                  inspectedNode.customVerilog !== inspectedNodeDef.verilogModule && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateProject(
                          (p) => ({
                            ...p,
                            nodes: p.nodes.map((n) =>
                              n.id === inspectedNode.id ? { ...n, customVerilog: undefined } : n
                            ),
                          }),
                          `Reset ${inspectedNode.instanceName} Verilog RTL to library default.`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded border border-slate-600 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset Default
                    </button>
                  )}

                <button
                  type="button"
                  onClick={() =>
                    handleCopyCode(inspectedNode.customVerilog ?? inspectedNodeDef.verilogModule)
                  }
                  className="inline-flex items-center gap-1 rounded border border-slate-600 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
                >
                  {copiedRtl ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy Code
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      `${inspectedNodeDef.id}.v`,
                      inspectedNode.customVerilog ?? inspectedNodeDef.verilogModule
                    )
                  }
                  className="inline-flex items-center gap-1 rounded border border-slate-600 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download .v
                </button>

                <button
                  type="button"
                  onClick={() => setShowRtlFullscreen(false)}
                  className="inline-flex items-center gap-1 rounded bg-[#00979D] px-3 py-1 text-xs font-medium text-white hover:bg-[#008287]"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  Exit Full Screen
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 p-3 flex flex-col">
              <VerilogCodeEditor
                value={inspectedNode.customVerilog ?? inspectedNodeDef.verilogModule}
                onChange={(code) => {
                  onUpdateProject((p) => ({
                    ...p,
                    nodes: p.nodes.map((n) =>
                      n.id === inspectedNode.id ? { ...n, customVerilog: code } : n
                    ),
                  }));
                }}
                heightClassName="flex-1 h-full"
                fontSize="md"
              />
            </div>

            <div className="flex items-center justify-between border-t border-slate-800 bg-[#1E293B] px-5 py-1.5 text-[11px] font-mono text-slate-400">
              <span>
                Verilog-2001 / ECP5 RTL ·{' '}
                {(inspectedNode.customVerilog ?? inspectedNodeDef.verilogModule).split('\n').length}{' '}
                lines
              </span>
              <span>Press Esc to exit full screen</span>
            </div>
          </div>
        </div>
      )}

      {/* Generated Top-Level Verilog Modal */}
      {showTopRtlModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-4xl rounded-lg border border-[#DCE0E4] bg-white shadow-xl overflow-hidden flex flex-col max-h-[86vh]">
            <div className="flex items-center justify-between border-b border-[#DCE0E4] bg-[#F4F6F7] px-5 py-3 shrink-0">
              <div className="flex items-center gap-2">
                <FileCode className="w-4 h-4 text-[#00979D]" />
                <h3 className="font-mono text-sm font-semibold text-slate-800">
                  top.v — Auto-Generated ECP5 Top-Level Verilog
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleCopyCode(topVerilog)}
                  className="inline-flex items-center gap-1 rounded border border-[#DCE0E4] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {copiedRtl ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy
                    </>
                  )}
                </button>
                <button
                  onClick={() => downloadTextFile('top.v', topVerilog)}
                  className="inline-flex items-center gap-1 rounded border border-[#DCE0E4] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download top.v
                </button>
                <button
                  onClick={() => setShowTopRtlModal(false)}
                  className="rounded p-1 text-slate-500 hover:bg-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-3 bg-[#0F172A] flex-1 min-h-0 flex">
              <VerilogCodeEditor
                value={topVerilog}
                readOnly
                heightClassName="h-[68vh] w-full"
                fontSize="md"
              />
            </div>
          </div>
        </div>
      )}
      {onSaveCustomIp && (
        <CreateIpBlockModal
          open={customIpModalOpen}
          prefillVerilog={customIpPrefill}
          onClose={() => {
            setCustomIpModalOpen(false);
            setCustomIpPrefill(undefined);
          }}
          onSave={async (block) => {
            await onSaveCustomIp(block);
            addBlockAt(block, 380, 160);
          }}
        />
      )}
    </div>
  );
};
