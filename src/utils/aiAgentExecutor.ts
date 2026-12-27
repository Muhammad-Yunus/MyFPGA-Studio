import { COLORLIGHT_BOARDS } from '../data/boards';
import { getAllCatalogBlocks, getIpBlock } from '../data/ipCatalog';
import {
  CanvasNode,
  CanvasWire,
  FpgaProject,
  IoStandard,
  IpBlockDefinition,
  PinAssignment,
  PipelineStageId,
  PullMode,
} from '../types/fpga';
import { computeCompactTidyLayout } from './canvasLayout';
import {
  describeBoardPin,
  ensurePinForAddedNode,
  normalizePinSite,
  removePinsForDeletedNode,
  updateNodePinSynced,
} from './pinSync';
import { verifyProjectPreflight } from './rtlVerifier';
import { lintVerilogSource } from './verilogLinter';
import { getSchematicNodeHeight, snapToSchematicGrid } from './wireRouter';

export const ECP5_DEVICE_LIMITS = {
  luts: 24288,
  ebrs: 56,
  plls: 2,
  dsps: 28,
} as const;

export interface ResourceSummary {
  luts: number;
  lutsMax: number;
  lutsPct: number;
  ebrs: number;
  ebrsMax: number;
  ebrsPct: number;
  plls: number;
  pllsMax: number;
  pllsPct: number;
  dsps: number;
  dspsMax: number;
  dspsPct: number;
  fitsOnDevice: boolean;
  warnings: string[];
}

export interface AgentToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface AgentToolTrace {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  ok: boolean;
  summary: string;
  durationMs: number;
  requiresConfirmation?: boolean;
}

export interface AgentPipelineStageResult {
  ok: boolean;
  stage: PipelineStageId;
  runner: 'host-toolchain' | 'local-bridge' | 'preflight';
  status: 'success' | 'error' | 'preflight' | 'running';
  metrics?: {
    achievedFreqMhz?: number;
    lutsUsed?: number;
    ebrUsed?: number;
    pllUsed?: number;
    wnsNs?: number;
    tnsNs?: number;
    bitstreamBytes?: number;
  };
  diagnostics?: Array<{ severity: string; source: string; message: string }>;
  hints?: Array<{ code: string; severity: string; title: string; detail: string }>;
  logTail: string[];
  error?: string;
}

export interface AgentExecutionContext {
  getProject: () => FpgaProject;
  setProject: (next: FpgaProject) => void;
  customIpBlocks: IpBlockDefinition[];
  bridgeConnected: boolean;
  hostToolchainAvailable: boolean;
  allowAutoFlash: boolean;
  runPipelineStage: (
    stage: PipelineStageId,
    projectOverride: FpgaProject
  ) => Promise<AgentPipelineStageResult>;
}

export interface AgentChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  traces?: AgentToolTrace[];
  error?: string;
  requiresFlashConfirmation?: boolean;
  timestamp: string;
}

export interface AgentLoopCallbacks {
  onTracesUpdate?: (traces: AgentToolTrace[]) => void;
  onStatusText?: (status: string) => void;
  onProjectMutated?: (project: FpgaProject) => void;
}

export interface AgentRunResult {
  text: string;
  traces: AgentToolTrace[];
  conversationSteps: unknown[];
  requiresFlashConfirmation: boolean;
  stopped?: boolean;
  error?: string;
}

const VALID_IO_STANDARDS: ReadonlySet<IoStandard> = new Set([
  'LVCMOS33',
  'LVCMOS25',
  'LVCMOS18',
  'LVDS',
  'SSTL135_I',
]);

const VALID_PULL_MODES: ReadonlySet<PullMode> = new Set([
  'NONE',
  'UP',
  'DOWN',
  'KEEPER',
]);

export function computeResourceSummary(
  project: FpgaProject,
  customIpBlocks?: IpBlockDefinition[]
): ResourceSummary {
  let luts = 0;
  let ebrs = 0;
  let plls = 0;
  let dsps = 0;

  for (const node of project.nodes) {
    if (node.blockId === 'basic_info') continue;
    const def = getIpBlock(node.blockId, customIpBlocks);
    if (!def) continue;
    luts += def.resources.luts || 0;
    ebrs += def.resources.ebrs || 0;
    plls += def.resources.plls || 0;
    dsps += def.resources.dsps || 0;
  }

  const warnings: string[] = [];
  if (luts > ECP5_DEVICE_LIMITS.luts) {
    warnings.push(`LUT4 usage (${luts}) exceeds LFE5U-25F limit (${ECP5_DEVICE_LIMITS.luts}).`);
  } else if (luts > ECP5_DEVICE_LIMITS.luts * 0.85) {
    warnings.push(`LUT4 usage is high (${luts}/${ECP5_DEVICE_LIMITS.luts}).`);
  }
  if (ebrs > ECP5_DEVICE_LIMITS.ebrs) {
    warnings.push(`DP16KD EBR usage (${ebrs}) exceeds limit (${ECP5_DEVICE_LIMITS.ebrs}).`);
  }
  if (plls > ECP5_DEVICE_LIMITS.plls) {
    warnings.push(`EHXPLLL PLL usage (${plls}) exceeds limit (${ECP5_DEVICE_LIMITS.plls}).`);
  }
  if (dsps > ECP5_DEVICE_LIMITS.dsps) {
    warnings.push(`DSP usage (${dsps}) exceeds limit (${ECP5_DEVICE_LIMITS.dsps}).`);
  }

  const pct = (used: number, max: number) =>
    max > 0 ? Math.min(999, Math.round((used / max) * 1000) / 10) : 0;

  return {
    luts,
    lutsMax: ECP5_DEVICE_LIMITS.luts,
    lutsPct: pct(luts, ECP5_DEVICE_LIMITS.luts),
    ebrs,
    ebrsMax: ECP5_DEVICE_LIMITS.ebrs,
    ebrsPct: pct(ebrs, ECP5_DEVICE_LIMITS.ebrs),
    plls,
    pllsMax: ECP5_DEVICE_LIMITS.plls,
    pllsPct: pct(plls, ECP5_DEVICE_LIMITS.plls),
    dsps,
    dspsMax: ECP5_DEVICE_LIMITS.dsps,
    dspsPct: pct(dsps, ECP5_DEVICE_LIMITS.dsps),
    fitsOnDevice:
      luts <= ECP5_DEVICE_LIMITS.luts &&
      ebrs <= ECP5_DEVICE_LIMITS.ebrs &&
      plls <= ECP5_DEVICE_LIMITS.plls &&
      dsps <= ECP5_DEVICE_LIMITS.dsps,
    warnings,
  };
}

function getValidBoardPinSet(revision: FpgaProject['boardRevision']): Set<string> {
  const board = COLORLIGHT_BOARDS[revision];
  const valid = new Set<string>([
    normalizePinSite(board.oscPin),
    normalizePinSite(board.led1Pin),
    normalizePinSite(board.key1Pin),
  ]);
  for (const h of board.hub75Headers) {
    for (const pin of Object.values(h.pins)) {
      valid.add(normalizePinSite(pin));
    }
  }
  return valid;
}

function sanitizeInstanceName(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/^_+/, '')
    .replace(/_+/g, '_');
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `u_${cleaned}` : cleaned;
}

function getNodePorts(node: CanvasNode, customIpBlocks: IpBlockDefinition[]) {
  if (Array.isArray(node.portsOverride) && node.portsOverride.length > 0) {
    return node.portsOverride;
  }
  const def = getIpBlock(node.blockId, customIpBlocks);
  return def ? def.ports : [];
}

function computeNodeHeight(node: CanvasNode, customIpBlocks: IpBlockDefinition[]): number {
  if (node.blockId === 'basic_info') return node.height ?? 180;
  const ports = getNodePorts(node, customIpBlocks);
  const inCount = ports.filter((p) => p.direction === 'input').length;
  const outCount = ports.filter((p) => p.direction === 'output' || p.direction === 'inout').length;
  return getSchematicNodeHeight(inCount, outCount);
}

function pickUniqueInstanceName(
  base: string,
  existingNodes: CanvasNode[]
): string {
  const taken = new Set(existingNodes.map((n) => n.instanceName.toLowerCase()));
  const cleanBase = sanitizeInstanceName(base, 'u_block');
  if (!taken.has(cleanBase.toLowerCase())) return cleanBase;
  let i = 1;
  while (taken.has(`${cleanBase}_${i}`.toLowerCase())) i++;
  return `${cleanBase}_${i}`;
}

function summarizeToolCall(name: string, args: Record<string, unknown>, result: Record<string, unknown>): string {
  if (result.requiresConfirmation) {
    return 'Awaiting user confirmation for hardware flash';
  }
  if (result.ok === false) {
    const err = typeof result.error === 'string' ? result.error : 'Failed';
    return err.length > 72 ? `${err.slice(0, 69)}...` : err;
  }
  switch (name) {
    case 'inspect_workspace': {
      const nodeCount = typeof result.nodeCount === 'number' ? result.nodeCount : 0;
      const wireCount = typeof result.wireCount === 'number' ? result.wireCount : 0;
      return `${result.boardRevision || ''} · ${nodeCount} blocks, ${wireCount} wires`;
    }
    case 'list_catalog_blocks': {
      const total = typeof result.matchedCount === 'number' ? result.matchedCount : 0;
      const q = args.query ? `"${String(args.query)}"` : String(args.collection || args.category || 'catalog');
      return `Found ${total} block(s) for ${q}`;
    }
    case 'add_block': {
      const inst = String(result.instanceName || args.blockId);
      const pin = result.assignedPin ? ` [${String(result.assignedPin)}]` : '';
      return `Added ${inst} (${String(args.blockId)})${pin}`;
    }
    case 'remove_block':
      return `Removed ${String(result.removedInstance || args.nodeId)}`;
    case 'update_block_parameters':
      return `Updated ${String(result.instanceName || args.nodeId)}`;
    case 'connect_ports':
      return `Wired ${String(result.summary || `${args.sourcePortId} → ${args.targetPortId}`)}`;
    case 'disconnect_wire':
      return `Removed ${Number(result.removedCount ?? 0)} wire(s)`;
    case 'assign_pin':
      return `${String(result.signalName)} → ${String(result.physicalPin)} (${String(result.connector || '')})`;
    case 'auto_layout':
      return `Regenerated schematic layout (${Number(result.nodeCount ?? 0)} nodes)`;
    case 'add_markdown_note':
      return 'Added Markdown note block';
    case 'clear_canvas':
      return 'Cleared canvas workspace';
    case 'verify_design': {
      const passed = Boolean(result.passed);
      const errs = Number(result.errorCount ?? 0);
      const warns = Number(result.warningCount ?? 0);
      return passed
        ? `Pre-flight passed (${warns} warning${warns === 1 ? '' : 's'})`
        : `${errs} error(s), ${warns} warning(s)`;
    }
    case 'run_pipeline_stage':
      return `${String(args.stage)}: ${String(result.status || 'done')} (${String(result.runner || '')})`;
    default:
      return name;
  }
}

export async function executeAgentToolCall(
  call: AgentToolCall,
  ctx: AgentExecutionContext
): Promise<{ result: Record<string, unknown>; summary: string; ok: boolean; requiresConfirmation?: boolean }> {
  const args = call.arguments || {};
  const project = ctx.getProject();
  const board = COLORLIGHT_BOARDS[project.boardRevision];

  const finish = (
    result: Record<string, unknown>,
    requiresConfirmation = false
  ) => {
    const ok = result.ok !== false && result.passed !== false;
    return {
      result,
      summary: summarizeToolCall(call.name, args, result),
      ok: call.name === 'verify_design' ? Boolean(result.passed) : ok,
      requiresConfirmation,
    };
  };

  try {
    switch (call.name) {
      case 'inspect_workspace': {
        const resSummary = computeResourceSummary(project, ctx.customIpBlocks);
        const j1 = board.hub75Headers[0]?.pins;
        return finish({
          ok: true,
          projectId: project.id,
          projectName: project.name,
          filename: project.filename,
          boardRevision: project.boardRevision,
          hub75BufferBypassed: project.hub75BufferBypassed,
          boardDefaults: {
            oscPin: board.oscPin,
            oscFreqMhz: board.oscFreqMhz,
            key1Pin: board.key1Pin,
            led1Pin: board.led1Pin,
            hub75J1: j1
              ? {
                  r0: j1.r0,
                  g0: j1.g0,
                  b0: j1.b0,
                  r1: j1.r1,
                  g1: j1.g1,
                  b1: j1.b1,
                  clk: j1.clk,
                  lat: j1.lat,
                  oe: j1.oe,
                }
              : null,
          },
          toolchain: {
            bridgeConnected: ctx.bridgeConnected,
            hostToolchainAvailable: ctx.hostToolchainAvailable,
            allowAutoFlash: ctx.allowAutoFlash,
          },
          resourceSummary: resSummary,
          nodeCount: project.nodes.length,
          wireCount: project.wires.length,
          pinCount: project.pins.length,
          nodes: project.nodes.map((n) => {
            const def = getIpBlock(n.blockId, ctx.customIpBlocks);
            const ports = getNodePorts(n, ctx.customIpBlocks).map((p) => ({
              id: p.id,
              name: p.name,
              direction: p.direction,
              width: p.width,
              type: p.type,
            }));
            return {
              id: n.id,
              blockId: n.blockId,
              instanceName: n.instanceName,
              title: n.titleOverride || def?.title || n.blockId,
              x: n.x,
              y: n.y,
              parameterValues: n.parameterValues,
              hasCustomVerilog: Boolean(n.customVerilog),
              ports,
            };
          }),
          wires: project.wires.map((w) => ({
            id: w.id,
            sourceNodeId: w.sourceNodeId,
            sourcePortId: w.sourcePortId,
            targetNodeId: w.targetNodeId,
            targetPortId: w.targetPortId,
          })),
          pins: project.pins.map((p) => ({
            id: p.id,
            signalName: p.signalName,
            physicalPin: p.physicalPin,
            direction: p.direction,
            pullMode: p.pullMode,
            ioStandard: p.ioStandard,
            connector: p.connector,
            isHub75: Boolean(p.isHub75),
          })),
          lastBuild: {
            status: project.buildReport.status,
            runner: project.buildReport.runner,
            stageStates: project.buildReport.stageStates,
            targetFreqMhz: project.buildReport.targetFreqMhz,
            achievedFreqMhz: project.buildReport.achievedFreqMhz,
            lutsUsed: project.buildReport.lutsUsed,
            bitstreamBytes: project.buildReport.bitstreamBytes,
          },
        });
      }

      case 'list_catalog_blocks': {
        const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
        const category = typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';
        const collection =
          typeof args.collection === 'string' ? args.collection.trim().toLowerCase() : '';
        const rawLimit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? args.limit : 35;
        const limit = Math.max(1, Math.min(80, Math.round(rawLimit)));

        const all = getAllCatalogBlocks();
        // Merge any custom blocks passed in context that aren't registered globally
        const byId = new Map<string, IpBlockDefinition>();
        for (const b of ctx.customIpBlocks) byId.set(b.id, b);
        for (const b of all) {
          if (!byId.has(b.id)) byId.set(b.id, b);
        }

        const matched = Array.from(byId.values()).filter((b) => {
          if (category && b.category.toLowerCase() !== category) return false;
          if (collection && (b.collection || 'ecp5-core').toLowerCase() !== collection) return false;
          if (query) {
            const hay = `${b.id} ${b.name} ${b.title} ${b.subtitle} ${b.description} ${b.collection || ''}`.toLowerCase();
            const tokens = query.split(/\s+/).filter(Boolean);
            if (!tokens.every((t) => hay.includes(t))) return false;
          }
          return true;
        });

        const blocks = matched.slice(0, limit).map((b) => ({
          blockId: b.id,
          title: b.title,
          subtitle: b.subtitle,
          category: b.category,
          collection: b.collection || 'ecp5-core',
          isCustom: Boolean(b.isCustom),
          resources: b.resources,
          ports: b.ports.map((p) => ({
            id: p.id,
            name: p.name,
            direction: p.direction,
            width: p.width,
            type: p.type,
          })),
          parameters: b.parameters.map((pm) => ({
            name: pm.name,
            type: pm.type,
            defaultValue: pm.defaultValue,
            ...(pm.options ? { options: pm.options } : {}),
          })),
        }));

        return finish({
          ok: true,
          matchedCount: matched.length,
          returnedCount: blocks.length,
          blocks,
          hint:
            matched.length > limit
              ? `Showing first ${limit} of ${matched.length}. Refine with query, category, or collection.`
              : undefined,
        });
      }

      case 'add_block': {
        const blockId = typeof args.blockId === 'string' ? args.blockId.trim() : '';
        if (!blockId) {
          return finish({ ok: false, error: 'blockId is required.' });
        }
        const def = getIpBlock(blockId, ctx.customIpBlocks);
        if (!def) {
          const lower = blockId.toLowerCase();
          const suggestions = getAllCatalogBlocks()
            .filter(
              (b) =>
                b.id.toLowerCase().includes(lower) ||
                b.title.toLowerCase().includes(lower) ||
                lower.includes(b.id.toLowerCase().slice(0, 4))
            )
            .slice(0, 8)
            .map((b) => b.id);
          return finish({
            ok: false,
            error: `Block '${blockId}' does not exist in the catalog or custom library.`,
            hint: 'Call list_catalog_blocks first and use an exact blockId.',
            suggestions,
          });
        }

        const paramValues: Record<string, string | number | boolean> = {};
        for (const p of def.parameters) {
          paramValues[p.name] = p.defaultValue;
        }
        if (args.parameters && typeof args.parameters === 'object' && !Array.isArray(args.parameters)) {
          for (const [k, v] of Object.entries(args.parameters as Record<string, unknown>)) {
            if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
              paramValues[k] = v;
            }
          }
        }

        // Enforce board-specific defaults for I/O pins when not explicitly overridden
        const rawParamObj = (args.parameters && typeof args.parameters === 'object'
          ? (args.parameters as Record<string, unknown>)
          : {}) as Record<string, unknown>;
        if (blockId === 'ice_input_pin') {
          if (!rawParamObj.PIN) {
            const sigLower = String(rawParamObj.SIGNAL || args.instanceName || '').toLowerCase();
            paramValues.PIN = /clk|clock/.test(sigLower) ? board.oscPin : board.key1Pin;
          } else {
            paramValues.PIN = normalizePinSite(String(rawParamObj.PIN));
          }
        } else if (blockId === 'ice_output_pin') {
          if (!rawParamObj.PIN) {
            const hasOtherOut = project.nodes.some((n) => n.blockId === 'ice_output_pin');
            if (!hasOtherOut) {
              paramValues.PIN = board.led1Pin;
            } else {
              // Auto-pick unused HUB75 J1 pin
              const used = new Set(project.pins.map((p) => normalizePinSite(p.physicalPin)));
              const j1 = board.hub75Headers[0].pins;
              const j1Pool = [j1.r0, j1.g0, j1.b0, j1.r1, j1.g1, j1.b1, j1.a, j1.b, j1.c, j1.d, j1.e, j1.clk, j1.lat, j1.oe].map(normalizePinSite);
              paramValues.PIN = j1Pool.find((p) => !used.has(p)) || j1.r0;
            }
          } else {
            paramValues.PIN = normalizePinSite(String(rawParamObj.PIN));
          }
        }

        const requestedName =
          typeof args.instanceName === 'string' && args.instanceName.trim()
            ? args.instanceName.trim()
            : typeof paramValues.SIGNAL === 'string' && paramValues.SIGNAL.trim()
            ? paramValues.SIGNAL.trim()
            : def.name;
        const instanceName = pickUniqueInstanceName(requestedName, project.nodes);

        if ((blockId === 'ice_input_pin' || blockId === 'ice_output_pin') && !rawParamObj.SIGNAL) {
          paramValues.SIGNAL = instanceName;
        }

        const defaultX = snapToSchematicGrid(120 + (project.nodes.length % 4) * 380);
        const defaultY = snapToSchematicGrid(120 + Math.floor(project.nodes.length / 4) * 180);
        const node: CanvasNode = {
          id: `node_${blockId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          blockId,
          instanceName,
          x: typeof args.x === 'number' && Number.isFinite(args.x) ? snapToSchematicGrid(args.x) : defaultX,
          y: typeof args.y === 'number' && Number.isFinite(args.y) ? snapToSchematicGrid(args.y) : defaultY,
          parameterValues: paramValues,
        };

        let nextProject: FpgaProject;
        let assignedPin: string | undefined;
        if (blockId === 'ice_input_pin' || blockId === 'ice_output_pin') {
          nextProject = {
            ...ensurePinForAddedNode(project, node),
            updatedAt: new Date().toISOString(),
          };
          const createdNode = nextProject.nodes.find((n) => n.id === node.id);
          assignedPin = String(createdNode?.parameterValues?.PIN || paramValues.PIN || '');
        } else {
          nextProject = {
            ...project,
            nodes: [...project.nodes, node],
            updatedAt: new Date().toISOString(),
          };
        }

        ctx.setProject(nextProject);
        const resSummary = computeResourceSummary(nextProject, ctx.customIpBlocks);
        const finalNode = nextProject.nodes.find((n) => n.id === node.id) || node;

        return finish({
          ok: true,
          nodeId: finalNode.id,
          blockId: finalNode.blockId,
          instanceName: finalNode.instanceName,
          assignedPin,
          parameterValues: finalNode.parameterValues,
          ports: def.ports.map((p) => ({
            id: p.id,
            name: p.name,
            direction: p.direction,
            width: p.width,
            type: p.type,
          })),
          resourceSummary: resSummary,
        });
      }

      case 'remove_block': {
        const nodeId = typeof args.nodeId === 'string' ? args.nodeId.trim() : '';
        const target = project.nodes.find((n) => n.id === nodeId);
        if (!target) {
          return finish({
            ok: false,
            error: `Node '${nodeId}' not found.`,
            availableNodeIds: project.nodes.map((n) => ({ id: n.id, instanceName: n.instanceName })),
          });
        }
        const nextProject: FpgaProject = {
          ...removePinsForDeletedNode(project, nodeId),
          updatedAt: new Date().toISOString(),
        };
        ctx.setProject(nextProject);
        return finish({
          ok: true,
          removedNodeId: nodeId,
          removedInstance: target.instanceName,
          resourceSummary: computeResourceSummary(nextProject, ctx.customIpBlocks),
        });
      }

      case 'update_block_parameters': {
        const nodeId = typeof args.nodeId === 'string' ? args.nodeId.trim() : '';
        const node = project.nodes.find((n) => n.id === nodeId);
        if (!node) {
          return finish({
            ok: false,
            error: `Node '${nodeId}' not found.`,
            availableNodeIds: project.nodes.map((n) => ({ id: n.id, instanceName: n.instanceName })),
          });
        }
        const def = getIpBlock(node.blockId, ctx.customIpBlocks);

        if (typeof args.customVerilog === 'string' && args.customVerilog.trim()) {
          const lintDiags = lintVerilogSource(args.customVerilog);
          const lintErrors = lintDiags.filter((d) => d.severity === 'error');
          if (lintErrors.length > 0) {
            return finish({
              ok: false,
              error: `customVerilog rejected by Verilog-2001 linter (${lintErrors.length} error(s)). Fix syntax and retry.`,
              lintErrors: lintErrors.slice(0, 10),
            });
          }
        }

        const paramPatch =
          args.parameters && typeof args.parameters === 'object' && !Array.isArray(args.parameters)
            ? (args.parameters as Record<string, unknown>)
            : {};

        // Validate enum parameter options if defined
        if (def) {
          for (const [key, val] of Object.entries(paramPatch)) {
            const meta = def.parameters.find((p) => p.name === key);
            if (meta?.options && meta.options.length > 0 && !meta.options.includes(String(val))) {
              return finish({
                ok: false,
                error: `Invalid value '${String(val)}' for parameter '${key}'. Allowed options: ${meta.options.join(', ')}`,
              });
            }
          }
        }

        const nextParams = { ...node.parameterValues };
        for (const [k, v] of Object.entries(paramPatch)) {
          if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
            nextParams[k] = v;
          }
        }

        let nextProject: FpgaProject = {
          ...project,
          nodes: project.nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  instanceName:
                    typeof args.instanceName === 'string' && args.instanceName.trim()
                      ? sanitizeInstanceName(args.instanceName, n.instanceName)
                      : n.instanceName,
                  parameterValues: nextParams,
                  ...(typeof args.customVerilog === 'string' && args.customVerilog.trim()
                    ? { customVerilog: args.customVerilog }
                    : {}),
                }
              : n
          ),
          updatedAt: new Date().toISOString(),
        };

        if (node.blockId === 'ice_input_pin' || node.blockId === 'ice_output_pin') {
          nextProject = updateNodePinSynced(nextProject, nodeId, {
            instanceName:
              typeof args.instanceName === 'string' ? sanitizeInstanceName(args.instanceName, node.instanceName) : undefined,
            signal: typeof paramPatch.SIGNAL === 'string' ? paramPatch.SIGNAL : undefined,
            pin: typeof paramPatch.PIN === 'string' ? paramPatch.PIN : undefined,
          });
        }

        ctx.setProject(nextProject);
        const updated = nextProject.nodes.find((n) => n.id === nodeId)!;
        return finish({
          ok: true,
          nodeId,
          instanceName: updated.instanceName,
          parameterValues: updated.parameterValues,
          hasCustomVerilog: Boolean(updated.customVerilog),
        });
      }

      case 'connect_ports': {
        const srcNodeId = typeof args.sourceNodeId === 'string' ? args.sourceNodeId.trim() : '';
        const srcPortId = typeof args.sourcePortId === 'string' ? args.sourcePortId.trim() : '';
        const dstNodeId = typeof args.targetNodeId === 'string' ? args.targetNodeId.trim() : '';
        const dstPortId = typeof args.targetPortId === 'string' ? args.targetPortId.trim() : '';

        const srcNode = project.nodes.find((n) => n.id === srcNodeId);
        const dstNode = project.nodes.find((n) => n.id === dstNodeId);
        if (!srcNode) {
          return finish({
            ok: false,
            error: `Source node '${srcNodeId}' not found.`,
            availableNodes: project.nodes.map((n) => ({ id: n.id, instanceName: n.instanceName })),
          });
        }
        if (!dstNode) {
          return finish({
            ok: false,
            error: `Target node '${dstNodeId}' not found.`,
            availableNodes: project.nodes.map((n) => ({ id: n.id, instanceName: n.instanceName })),
          });
        }
        if (srcNodeId === dstNodeId) {
          return finish({ ok: false, error: 'Cannot wire a node directly to itself.' });
        }

        const srcPorts = getNodePorts(srcNode, ctx.customIpBlocks);
        const dstPorts = getNodePorts(dstNode, ctx.customIpBlocks);
        const srcPort = srcPorts.find((p) => p.id === srcPortId) || srcPorts.find((p) => p.name === srcPortId);
        const dstPort = dstPorts.find((p) => p.id === dstPortId) || dstPorts.find((p) => p.name === dstPortId);

        if (!srcPort) {
          return finish({
            ok: false,
            error: `Port '${srcPortId}' not found on source node '${srcNode.instanceName}'.`,
            availablePorts: srcPorts.map((p) => ({ id: p.id, name: p.name, direction: p.direction, width: p.width })),
          });
        }
        if (!dstPort) {
          return finish({
            ok: false,
            error: `Port '${dstPortId}' not found on target node '${dstNode.instanceName}'.`,
            availablePorts: dstPorts.map((p) => ({ id: p.id, name: p.name, direction: p.direction, width: p.width })),
          });
        }
        if (srcPort.direction === 'input') {
          return finish({
            ok: false,
            error: `Source port '${srcNode.instanceName}.${srcPort.id}' is an INPUT, not an OUTPUT.`,
            hint: 'connect_ports requires sourcePortId to be an output/inout port driving an input/inout port.',
          });
        }
        if (dstPort.direction === 'output') {
          return finish({
            ok: false,
            error: `Target port '${dstNode.instanceName}.${dstPort.id}' is an OUTPUT, not an INPUT.`,
            hint: 'connect_ports requires targetPortId to be an input/inout port.',
          });
        }

        const duplicate = project.wires.find(
          (w) =>
            w.sourceNodeId === srcNodeId &&
            w.sourcePortId === srcPort.id &&
            w.targetNodeId === dstNodeId &&
            w.targetPortId === dstPort.id
        );
        if (duplicate) {
          return finish({
            ok: true,
            wireId: duplicate.id,
            alreadyConnected: true,
            summary: `${srcNode.instanceName}.${srcPort.id} → ${dstNode.instanceName}.${dstPort.id}`,
          });
        }

        // Prevent driving the same single input port from two drivers
        const existingDriver = project.wires.find(
          (w) => w.targetNodeId === dstNodeId && w.targetPortId === dstPort.id
        );
        const filteredWires = existingDriver
          ? project.wires.filter((w) => w.id !== existingDriver.id)
          : project.wires;

        const wire: CanvasWire = {
          id: `wire_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          sourceNodeId: srcNodeId,
          sourcePortId: srcPort.id,
          targetNodeId: dstNodeId,
          targetPortId: dstPort.id,
        };

        const nextProject: FpgaProject = {
          ...project,
          wires: [...filteredWires, wire],
          updatedAt: new Date().toISOString(),
        };
        ctx.setProject(nextProject);

        return finish({
          ok: true,
          wireId: wire.id,
          replacedWireId: existingDriver?.id,
          widthWarning:
            srcPort.width !== dstPort.width && srcNode.blockId !== 'ice_constant'
              ? `Bit width mismatch: ${srcPort.width}-bit → ${dstPort.width}-bit`
              : undefined,
          summary: `${srcNode.instanceName}.${srcPort.id} → ${dstNode.instanceName}.${dstPort.id}`,
        });
      }

      case 'disconnect_wire': {
        const wireId = typeof args.wireId === 'string' ? args.wireId.trim() : '';
        let removed = 0;
        let nextWires: CanvasWire[];
        if (wireId) {
          nextWires = project.wires.filter((w) => w.id !== wireId);
          removed = project.wires.length - nextWires.length;
        } else {
          nextWires = project.wires.filter(
            (w) =>
              !(
                w.sourceNodeId === args.sourceNodeId &&
                w.sourcePortId === args.sourcePortId &&
                w.targetNodeId === args.targetNodeId &&
                w.targetPortId === args.targetPortId
              )
          );
          removed = project.wires.length - nextWires.length;
        }
        ctx.setProject({ ...project, wires: nextWires, updatedAt: new Date().toISOString() });
        return finish({ ok: true, removedCount: removed });
      }

      case 'assign_pin': {
        const rawPin = typeof args.physicalPin === 'string' ? args.physicalPin : '';
        const pinSite = normalizePinSite(rawPin);
        if (!pinSite) {
          return finish({ ok: false, error: 'physicalPin is required (e.g. P6, R7, T6, C4).' });
        }
        const validSet = getValidBoardPinSet(project.boardRevision);
        if (!validSet.has(pinSite)) {
          const j1 = board.hub75Headers[0].pins;
          return finish({
            ok: false,
            error: `Pin '${pinSite}' is not a verified Colorlight 5A-75E ${project.boardRevision} ball coordinate.`,
            verifiedExamples: {
              oscPin: board.oscPin,
              key1Pin: board.key1Pin,
              led1Pin: board.led1Pin,
              hub75J1: [j1.r0, j1.g0, j1.b0, j1.r1, j1.g1, j1.b1, j1.clk, j1.lat, j1.oe],
            },
          });
        }

        const nodeId = typeof args.nodeId === 'string' ? args.nodeId.trim() : '';
        const matchedNode = nodeId ? project.nodes.find((n) => n.id === nodeId) : undefined;
        if (nodeId && !matchedNode) {
          return finish({ ok: false, error: `Node '${nodeId}' not found.` });
        }

        const reqDirRaw = typeof args.direction === 'string' ? args.direction.toUpperCase() : '';
        const direction: PinAssignment['direction'] =
          reqDirRaw === 'INPUT' || reqDirRaw === 'OUTPUT' || reqDirRaw === 'INOUT'
            ? reqDirRaw
            : matchedNode?.blockId === 'ice_input_pin'
            ? 'INPUT'
            : matchedNode?.blockId === 'ice_output_pin'
            ? 'OUTPUT'
            : 'OUTPUT';

        const meta = describeBoardPin(project.boardRevision, pinSite, direction);
        const allowModded = Boolean(args.allowModdedHub75Input) || project.hub75BufferBypassed;
        if (meta.isHub75 && direction === 'INPUT' && !allowModded) {
          return finish({
            ok: false,
            error: `Pin '${pinSite}' (${meta.connector} ${meta.hubLabel || ''}) is buffered through a unidirectional 74HC245 (output-only). Use '${board.key1Pin}' for pushbutton input or '${board.oscPin}' for clock.`,
          });
        }

        const signalName =
          typeof args.signalName === 'string' && args.signalName.trim()
            ? args.signalName.trim()
            : matchedNode
            ? String(matchedNode.parameterValues?.SIGNAL || matchedNode.instanceName)
            : '';
        if (!signalName) {
          return finish({ ok: false, error: 'Either nodeId or signalName must be provided.' });
        }

        // Check pin collision with a different signal
        const existingOnPin = project.pins.find(
          (p) =>
            normalizePinSite(p.physicalPin) === pinSite &&
            p.signalName.toLowerCase() !== signalName.toLowerCase() &&
            (!matchedNode || p.id !== `pin_${matchedNode.id}_0`)
        );
        if (existingOnPin) {
          return finish({
            ok: false,
            error: `Pin '${pinSite}' is already assigned to signal '${existingOnPin.signalName}'. Choose a free pin or reassign '${existingOnPin.signalName}' first.`,
          });
        }

        const pullRaw = typeof args.pullMode === 'string' ? args.pullMode.toUpperCase() : '';
        const pullMode: PullMode = VALID_PULL_MODES.has(pullRaw as PullMode)
          ? (pullRaw as PullMode)
          : direction === 'INPUT' && pinSite !== board.oscPin
          ? 'UP'
          : 'NONE';

        const ioRaw = typeof args.ioStandard === 'string' ? args.ioStandard.toUpperCase() : 'LVCMOS33';
        const ioStandard: IoStandard = VALID_IO_STANDARDS.has(ioRaw as IoStandard)
          ? (ioRaw as IoStandard)
          : 'LVCMOS33';

        let nextProject = project;
        if (matchedNode && (matchedNode.blockId === 'ice_input_pin' || matchedNode.blockId === 'ice_output_pin')) {
          nextProject = updateNodePinSynced(nextProject, matchedNode.id, {
            signal: signalName,
            pin: pinSite,
          });
          nextProject = {
            ...nextProject,
            pins: nextProject.pins.map((p) =>
              normalizePinSite(p.physicalPin) === pinSite && p.signalName.toLowerCase() === signalName.toLowerCase()
                ? { ...p, direction, pullMode, ioStandard, connector: meta.connector, bufferType: meta.bufferType, isHub75: meta.isHub75 }
                : p
            ),
            updatedAt: new Date().toISOString(),
          };
        } else {
          const idx = nextProject.pins.findIndex(
            (p) => p.signalName.toLowerCase() === signalName.toLowerCase()
          );
          const pinRecord: PinAssignment = {
            id: idx >= 0 ? nextProject.pins[idx].id : `pin_${sanitizeInstanceName(signalName, 'sig')}_${Date.now().toString(36)}`,
            signalName,
            physicalPin: pinSite,
            ioStandard,
            direction,
            pullMode,
            bufferType: meta.bufferType,
            connector: meta.connector,
            isHub75: meta.isHub75,
          };
          const nextPins =
            idx >= 0
              ? nextProject.pins.map((p, i) => (i === idx ? pinRecord : p))
              : [...nextProject.pins, pinRecord];
          nextProject = { ...nextProject, pins: nextPins, updatedAt: new Date().toISOString() };
        }

        ctx.setProject(nextProject);
        return finish({
          ok: true,
          signalName,
          physicalPin: pinSite,
          direction,
          pullMode,
          ioStandard,
          connector: meta.connector,
          bufferType: meta.bufferType,
          isHub75: meta.isHub75,
        });
      }

      case 'auto_layout': {
        const laidOut = computeCompactTidyLayout(
          project.nodes,
          project.wires,
          (node) => computeNodeHeight(node, ctx.customIpBlocks)
        );
        const nextProject: FpgaProject = {
          ...project,
          nodes: laidOut,
          updatedAt: new Date().toISOString(),
        };
        ctx.setProject(nextProject);
        return finish({ ok: true, nodeCount: laidOut.length });
      }

      case 'add_markdown_note': {
        const markdown = typeof args.markdown === 'string' ? args.markdown.trim() : '';
        if (!markdown) {
          return finish({ ok: false, error: 'markdown text is required.' });
        }
        const noteNode: CanvasNode = {
          id: `note_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          blockId: 'basic_info',
          instanceName: `note_${project.nodes.filter((n) => n.blockId === 'basic_info').length + 1}`,
          x: typeof args.x === 'number' && Number.isFinite(args.x) ? snapToSchematicGrid(args.x) : 40,
          y: typeof args.y === 'number' && Number.isFinite(args.y) ? snapToSchematicGrid(args.y) : 40,
          width: typeof args.width === 'number' && Number.isFinite(args.width) ? Math.max(220, args.width) : 360,
          height: typeof args.height === 'number' && Number.isFinite(args.height) ? Math.max(120, args.height) : 180,
          parameterValues: { INFO: markdown },
        };
        const nextProject: FpgaProject = {
          ...project,
          nodes: [...project.nodes, noteNode],
          updatedAt: new Date().toISOString(),
        };
        ctx.setProject(nextProject);
        return finish({ ok: true, noteNodeId: noteNode.id });
      }

      case 'clear_canvas': {
        const keepClock = args.keepClockPin !== false;
        const nextPins = keepClock
          ? project.pins.filter(
              (p) =>
                p.locked ||
                normalizePinSite(p.physicalPin) === normalizePinSite(board.oscPin)
            )
          : [];
        const nextProject: FpgaProject = {
          ...project,
          nodes: [],
          wires: [],
          pins: nextPins,
          updatedAt: new Date().toISOString(),
        };
        ctx.setProject(nextProject);
        return finish({
          ok: true,
          retainedPins: nextPins.map((p) => `${p.signalName} [${p.physicalPin}]`),
        });
      }

      case 'verify_design': {
        const preflight = verifyProjectPreflight(project, ctx.customIpBlocks);
        const resSummary = computeResourceSummary(project, ctx.customIpBlocks);
        const errorCount = preflight.diagnostics.filter((d) => d.severity === 'error').length;
        const warningCount = preflight.diagnostics.filter((d) => d.severity === 'warning').length;
        return finish({
          ok: true,
          passed: preflight.passed && resSummary.fitsOnDevice,
          errorCount,
          warningCount,
          diagnostics: preflight.diagnostics.slice(0, 30),
          resourceSummary: resSummary,
          targetFreqMhz: preflight.targetFreqMhz,
          yosysTail: preflight.yosysLines.slice(-12),
          nextpnrTail: preflight.nextpnrLines.slice(-12),
        });
      }

      case 'run_pipeline_stage': {
        const stageRaw = typeof args.stage === 'string' ? args.stage.trim().toLowerCase() : '';
        if (
          stageRaw !== 'synthesis' &&
          stageRaw !== 'pnr' &&
          stageRaw !== 'bitstream' &&
          stageRaw !== 'flash'
        ) {
          return finish({
            ok: false,
            error: "stage must be one of 'synthesis', 'pnr', 'bitstream', or 'flash'.",
          });
        }
        const stage = stageRaw as PipelineStageId;

        const preflight = verifyProjectPreflight(project, ctx.customIpBlocks);
        if (!preflight.passed) {
          return finish({
            ok: false,
            stage,
            status: 'error',
            error: 'Pre-flight verification failed. Fix diagnostics before running pipeline.',
            diagnostics: preflight.diagnostics.filter((d) => d.severity === 'error').slice(0, 15),
          });
        }

        if (stage === 'flash' && !ctx.allowAutoFlash) {
          return finish(
            {
              ok: false,
              requiresConfirmation: true,
              stage: 'flash',
              status: 'awaiting_confirmation',
              error:
                'Hardware flash paused for user confirmation. Ask the user to click Confirm Flash or enable Allow Auto-Flash.',
            },
            true
          );
        }

        const stageRes = await ctx.runPipelineStage(stage, project);
        return finish({
          ok: stageRes.ok,
          stage: stageRes.stage,
          runner: stageRes.runner,
          status: stageRes.status,
          metrics: stageRes.metrics,
          diagnostics: stageRes.diagnostics?.slice(0, 15),
          hints: stageRes.hints,
          logTail: stageRes.logTail.slice(-20),
          error: stageRes.error,
        });
      }

      default:
        return finish({ ok: false, error: `Unknown tool '${call.name}'.` });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return finish({ ok: false, error: msg });
  }
}

export async function runAgentLoop(params: {
  userPrompt: string;
  priorConversationSteps: unknown[];
  ctx: AgentExecutionContext;
  maxSteps?: number;
  signal?: AbortSignal;
  callbacks?: AgentLoopCallbacks;
}): Promise<AgentRunResult> {
  const { userPrompt, priorConversationSteps, ctx, maxSteps = 12, signal, callbacks } = params;
  const traces: AgentToolTrace[] = [];
  let conversationSteps: unknown[] = [...priorConversationSteps];
  let pendingUserPrompt: string | undefined = userPrompt;
  let pendingFunctionResults: Array<{ call_id: string; name: string; result: string }> | undefined;
  let finalText = '';
  let requiresFlashConfirmation = false;

  for (let iter = 0; iter < maxSteps; iter++) {
    if (signal?.aborted) {
      return {
        text: finalText || 'Agent stopped by user.',
        traces,
        conversationSteps,
        requiresFlashConfirmation,
        stopped: true,
      };
    }

    callbacks?.onStatusText?.(
      iter === 0 ? 'Inspecting & planning...' : `Agentic loop step ${iter + 1}/${maxSteps}...`
    );

    const res = await fetch('/api/ai/agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        userPrompt: pendingUserPrompt,
        steps: conversationSteps,
        functionResults: pendingFunctionResults,
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      interactionSteps?: unknown[];
      functionCalls?: AgentToolCall[];
      text?: string;
      finished?: boolean;
    };

    if (!res.ok) {
      return {
        text: '',
        traces,
        conversationSteps,
        requiresFlashConfirmation,
        error: data.error || `AI agent request failed (${res.status}).`,
      };
    }

    // Record user_input step once on the first turn so replay history stays accurate
    if (pendingUserPrompt) {
      conversationSteps.push({
        type: 'user_input',
        content: [{ type: 'text', text: pendingUserPrompt }],
      });
      pendingUserPrompt = undefined;
    }
    if (pendingFunctionResults) {
      for (const fr of pendingFunctionResults) {
        conversationSteps.push({
          type: 'function_result',
          call_id: fr.call_id,
          name: fr.name,
          result: fr.result,
        });
      }
      pendingFunctionResults = undefined;
    }

    if (Array.isArray(data.interactionSteps)) {
      conversationSteps.push(...data.interactionSteps);
    }

    const calls = Array.isArray(data.functionCalls) ? data.functionCalls : [];
    if (data.text) {
      finalText = data.text;
    }

    if (calls.length === 0 || data.finished) {
      break;
    }

    const nextResults: Array<{ call_id: string; name: string; result: string }> = [];
    for (const call of calls) {
      if (signal?.aborted) {
        return {
          text: finalText || 'Agent stopped by user.',
          traces,
          conversationSteps,
          requiresFlashConfirmation,
          stopped: true,
        };
      }

      callbacks?.onStatusText?.(`Running ${call.name}...`);
      const started = performance.now();
      const exec = await executeAgentToolCall(call, ctx);
      const durationMs = Math.round(performance.now() - started);

      const trace: AgentToolTrace = {
        id: call.id,
        name: call.name,
        args: call.arguments || {},
        result: exec.result,
        ok: exec.ok,
        summary: exec.summary,
        durationMs,
        requiresConfirmation: exec.requiresConfirmation,
      };
      traces.push(trace);
      if (exec.requiresConfirmation) {
        requiresFlashConfirmation = true;
      }
      callbacks?.onTracesUpdate?.([...traces]);
      callbacks?.onProjectMutated?.(ctx.getProject());

      nextResults.push({
        call_id: call.id,
        name: call.name,
        result: JSON.stringify(exec.result),
      });
    }

    pendingFunctionResults = nextResults;
  }

  return {
    text:
      finalText ||
      (traces.length > 0
        ? 'Completed tool actions. Inspect the trace cards above for details.'
        : 'No actions were executed.'),
    traces,
    conversationSteps,
    requiresFlashConfirmation,
  };
}
