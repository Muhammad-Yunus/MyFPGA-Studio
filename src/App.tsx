import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Archive,
  Blocks,
  Check,
  ChevronRight,
  Clock,
  Cpu,
  FolderKanban,
  FolderUp,
  LayoutGrid,
  Loader2,
  PanelLeftClose,
  Sparkles,
  Upload,
} from 'lucide-react';
import { AppLogoIcon } from './components/AppLogoIcon';
import { INITIAL_PROJECTS } from './data/sampleProjects';
import { getIpBlock, registerCustomIpBlocks } from './data/ipCatalog';
import { COLORLIGHT_BOARDS } from './data/boards';
import {
  BridgeState,
  BuildJobRecord,
  CanvasDockTab,
  DiagnosticHint,
  FlashOptions,
  FpgaProject,
  IpBlockDefinition,
  JtagDetectResult,
  NavView,
  PipelineStageId,
  PipelineStageStatus,
  ToolchainDoctorReport,
} from './types/fpga';
import {
  buildProjectSourceBundle,
  downloadProjectZip,
} from './utils/codeGenerators';
import { BridgeDonePayload, connectLocalBridge } from './utils/localBridge';
import { solveEcp5Pll } from './utils/pllSolver';
import { ensurePinForAddedNode, syncCanvasNodesFromPins } from './utils/pinSync';
import { verifyProjectPreflight } from './utils/rtlVerifier';
import { parseToolchainLogs } from './utils/verilogParser';
import { BridgeModal } from './components/BridgeModal';
import { NewProjectModal } from './components/NewProjectModal';
import { AiAgentPanel } from './components/AiAgentPanel';
import { AgentPipelineStageResult } from './utils/aiAgentExecutor';
import { ProjectsView } from './views/ProjectsView';
import { CanvasWorkspaceView } from './views/CanvasWorkspaceView';
import { PinPlannerView } from './views/PinPlannerView';
import { PllWizardView } from './views/PllWizardView';
import { IpLibraryView } from './views/IpLibraryView';
import { IcestudioImporterView } from './views/IcestudioImporterView';
import { TimingLogsView } from './views/TimingLogsView';

const NAV_ITEMS: Array<{ id: NavView; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'canvas', label: 'Canvas Workspace', icon: LayoutGrid },
  { id: 'pin-planner', label: 'Board Pin Planner', icon: Cpu },
  { id: 'pll-wizard', label: 'Clock / PLL Wizard', icon: Activity },
  { id: 'ip-library', label: 'IP Block Library', icon: Blocks },
  { id: 'icestudio-importer', label: 'Icestudio Importer', icon: FolderUp },
  { id: 'timing-logs', label: 'Timing & Logs', icon: Clock },
];

const PIPELINE_STAGES: Array<{
  id: PipelineStageId;
  step: number;
  label: string;
  tool: string;
}> = [
  { id: 'synthesis', step: 1, label: 'Synthesis', tool: 'Yosys (synth_ecp5)' },
  { id: 'pnr', step: 2, label: 'Place & Route', tool: 'nextpnr-ecp5' },
  { id: 'bitstream', step: 3, label: 'Generate Bitstream', tool: 'ecppack' },
  { id: 'flash', step: 4, label: 'Flash', tool: 'openFPGALoader' },
];

function deriveStageStates(
  rep: FpgaProject['buildReport']
): Record<PipelineStageId, PipelineStageStatus> {
  const explicit = rep.stageStates || {};
  const synthFallback: PipelineStageStatus =
    explicit.synthesis ||
    (rep.status === 'idle'
      ? 'idle'
      : rep.status === 'running'
      ? 'running'
      : rep.runner === 'preflight'
      ? rep.status === 'error'
        ? 'error'
        : 'preflight'
      : rep.logs.yosys.length > 0
      ? rep.status === 'error' && rep.logs.nextpnr.length === 0
        ? 'error'
        : 'success'
      : 'idle');

  const pnrFallback: PipelineStageStatus =
    explicit.pnr ||
    (rep.status === 'idle'
      ? 'idle'
      : rep.runner === 'preflight'
      ? rep.status === 'error'
        ? 'error'
        : 'preflight'
      : rep.logs.nextpnr.length > 0
      ? rep.status === 'error' && rep.logs.ecppack.length === 0
        ? 'error'
        : 'success'
      : 'idle');

  const bitstreamFallback: PipelineStageStatus =
    explicit.bitstream ||
    (rep.bitstreamBytes > 0
      ? 'success'
      : rep.runner === 'preflight' && rep.status === 'success'
      ? 'preflight'
      : rep.logs.ecppack.length > 0 && rep.status === 'error'
      ? 'error'
      : 'idle');

  const flashFallback: PipelineStageStatus = explicit.flash || 'idle';

  return {
    synthesis: synthFallback,
    pnr: pnrFallback,
    bitstream: bitstreamFallback,
    flash: flashFallback,
  };
}

export default function App() {
  const [projects, setProjects] = useState<FpgaProject[]>(INITIAL_PROJECTS);
  const [activeProjectId, setActiveProjectId] = useState<string>(INITIAL_PROJECTS[0].id);
  const [customIpBlocks, setCustomIpBlocks] = useState<IpBlockDefinition[]>([]);
  const [buildJobs, setBuildJobs] = useState<BuildJobRecord[]>([]);
  const [dbHydrated, setDbHydrated] = useState(false);

  const [activeView, setActiveView] = useState<NavView>('canvas');
  const [consoleMsg, setConsoleMsg] = useState<string>(
    'Connecting to SQLite workspace...'
  );
  const [runningStage, setRunningStage] = useState<PipelineStageId | null>(null);
  const [canvasDockTab, setCanvasDockTab] = useState<CanvasDockTab>('catalog');
  const [bridgeModalOpen, setBridgeModalOpen] = useState(false);
  const [newProjModalOpen, setNewProjModalOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ecp5_sidebar_collapsed_v1') === 'true';
    } catch {
      return false;
    }
  });
  const [flashOptions, setFlashOptions] = useState<FlashOptions>(() => {
    try {
      const saved = localStorage.getItem('ecp5_flash_opts_v1');
      if (saved) {
        return {
          mode: 'sram',
          cable: 'auto',
          freqHz: 100000,
          pins: '',
          cableIndex: null,
          icestudioCompat: false,
          ...(JSON.parse(saved) as Partial<FlashOptions>),
        };
      }
    } catch {
      // Ignore
    }
    return {
      mode: 'sram',
      cable: 'auto',
      freqHz: 100000,
      pins: '',
      cableIndex: null,
      icestudioCompat: false,
    };
  });

  const [bridge, setBridge] = useState<BridgeState>({
    connected: false,
    connecting: false,
    url: 'ws://127.0.0.1:8765',
    hostToolchainAvailable: false,
  });
  const [detecting, setDetecting] = useState(false);
  const [detectResult, setDetectResult] = useState<JtagDetectResult | null>(null);

  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const lastSavedSigsRef = useRef<Map<string, string>>(new Map());
  const bridgeLogsBufferRef = useRef<{
    yosys: string[];
    nextpnr: string[];
    ecppack: string[];
    openFPGALoader: string[];
  }>({ yosys: [], nextpnr: [], ecppack: [], openFPGALoader: [] });
  const pendingBridgeContextRef = useRef<{
    projectId: string;
    targetFreqMhz: number;
    diagnostics: NonNullable<FpgaProject['buildReport']['diagnostics']>;
  } | null>(null);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId]
  );

  // Save UI preferences locally
  useEffect(() => {
    try {
      localStorage.setItem('ecp5_sidebar_collapsed_v1', String(sidebarCollapsed));
      localStorage.setItem('ecp5_flash_opts_v1', JSON.stringify(flashOptions));
    } catch {
      // Ignore
    }
  }, [sidebarCollapsed, flashOptions]);

  // Keep IP registry synchronized with SQLite custom IP blocks
  useEffect(() => {
    registerCustomIpBlocks(customIpBlocks);
  }, [customIpBlocks]);

  // Hydrate projects, custom IP blocks, and toolchain availability from SQLite API on mount
  useEffect(() => {
    let cancelled = false;
    async function hydrate() {
      try {
        const [projRes, ipRes, toolRes] = await Promise.all([
          fetch('/api/projects'),
          fetch('/api/ip-blocks'),
          fetch('/api/toolchain/status'),
        ]);
        if (cancelled) return;

        if (ipRes.ok) {
          const ipData = (await ipRes.json()) as { ipBlocks?: IpBlockDefinition[] };
          if (Array.isArray(ipData.ipBlocks)) {
            registerCustomIpBlocks(ipData.ipBlocks);
            setCustomIpBlocks(ipData.ipBlocks);
          }
        }

        if (projRes.ok) {
          const projData = (await projRes.json()) as {
            projects?: FpgaProject[];
            activeProjectId?: string;
          };
          if (Array.isArray(projData.projects) && projData.projects.length > 0) {
            const syncedProjects = projData.projects.map((p) => syncCanvasNodesFromPins(p));
            for (const sp of syncedProjects) {
              lastSavedSigsRef.current.set(sp.id, JSON.stringify(sp));
            }
            setProjects(syncedProjects);
            const targetActive =
              projData.activeProjectId &&
              syncedProjects.some((p) => p.id === projData.activeProjectId)
                ? projData.activeProjectId
                : syncedProjects[0].id;
            setActiveProjectId(targetActive);
            setSaveStatus('saved');
            const activeObj = syncedProjects.find((p) => p.id === targetActive) || syncedProjects[0];
            setConsoleMsg(
              `SQLite workspace loaded (${syncedProjects.length} projects). Active: ${activeObj.filename}.`
            );
          }
        }

        if (toolRes.ok) {
          const toolData = (await toolRes.json()) as {
            available?: boolean;
            versions?: Record<string, string>;
            doctor?: ToolchainDoctorReport;
          };
          setBridge((b) => ({
            ...b,
            hostToolchainAvailable: Boolean(toolData.available),
            toolchainVersions: toolData.available || toolData.versions ? toolData.versions : b.toolchainVersions,
            doctor: toolData.doctor || b.doctor,
          }));
        }
      } catch {
        setConsoleMsg('Loaded workspace defaults (backend API unreachable).');
      } finally {
        if (!cancelled) setDbHydrated(true);
      }
    }
    hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshBuildJobs = useCallback(async (projectId: string) => {
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/builds`);
      if (res.ok) {
        const data = (await res.json()) as { builds?: BuildJobRecord[] };
        if (Array.isArray(data.builds)) setBuildJobs(data.builds);
      }
    } catch {
      // Ignore transient network error
    }
  }, []);

  useEffect(() => {
    if (!dbHydrated || !activeProject?.id) return;
    refreshBuildJobs(activeProject.id);
    fetch('/api/settings/active-project', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ activeProjectId: activeProject.id }),
    }).catch(() => {});
  }, [dbHydrated, activeProject?.id, refreshBuildJobs]);

  const persistProjectToDb = useCallback(async (projectSnapshot: FpgaProject): Promise<boolean> => {
    const serialized = JSON.stringify(projectSnapshot);
    setSaveStatus('saving');
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectSnapshot.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: serialized,
      });
      if (!res.ok) {
        setSaveStatus('error');
        return false;
      }
      lastSavedSigsRef.current.set(projectSnapshot.id, serialized);
      setLastSavedAt(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
      setSaveStatus('saved');
      return true;
    } catch {
      setSaveStatus('error');
      return false;
    }
  }, []);

  const handleSaveProjectNow = useCallback(async (): Promise<boolean> => {
    if (!activeProject) return false;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const ok = await persistProjectToDb(activeProject);
    if (ok) {
      setConsoleMsg(`Saved ${activeProject.filename} to SQLite workspace.`);
    } else {
      setConsoleMsg(`Failed to save ${activeProject.filename}. Please retry.`);
    }
    return ok;
  }, [activeProject, persistProjectToDb]);

  // Debounced auto-save active project mutations to SQLite
  useEffect(() => {
    if (!dbHydrated || !activeProject) return;
    const serialized = JSON.stringify(activeProject);
    const savedSig = lastSavedSigsRef.current.get(activeProject.id);
    if (serialized === savedSig) {
      setSaveStatus((prev) => (prev === 'saving' ? prev : 'saved'));
      return;
    }

    setSaveStatus('dirty');
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    const projectSnapshot = activeProject;
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void persistProjectToDb(projectSnapshot);
    }, 350);

    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [dbHydrated, activeProject, persistProjectToDb]);

  const updateProjectById = useCallback(
    (
      projectId: string,
      updater: (prev: FpgaProject) => FpgaProject,
      logMessage?: string
    ) => {
      setProjects((prevList) =>
        prevList.map((p) =>
          p.id === projectId
            ? { ...updater(p), updatedAt: new Date().toISOString().slice(0, 10) }
            : p
        )
      );
      if (logMessage) setConsoleMsg(logMessage);
    },
    []
  );

  const updateActiveProject = useCallback(
    (updater: (prev: FpgaProject) => FpgaProject, logMessage?: string) => {
      updateProjectById(activeProject.id, updater, logMessage);
    },
    [activeProject.id, updateProjectById]
  );

  const recordBuildJob = useCallback(
    async (projectId: string, job: Omit<BuildJobRecord, 'id' | 'projectId' | 'createdAt'>) => {
      try {
        await fetch(`/api/projects/${encodeURIComponent(projectId)}/builds`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...job,
            createdAt: new Date().toISOString(),
          }),
        });
        await refreshBuildJobs(projectId);
      } catch {
        // Ignore
      }
    },
    [refreshBuildJobs]
  );

  const handleBridgeDone = useCallback(
    async (payload: BridgeDonePayload) => {
      const ctx = pendingBridgeContextRef.current;
      const targetProjId = ctx?.projectId || activeProject.id;
      const targetFreq = ctx?.targetFreqMhz || activeProject.buildReport.targetFreqMhz || 50;
      const logs = {
        yosys: [...bridgeLogsBufferRef.current.yosys],
        nextpnr: [...bridgeLogsBufferRef.current.nextpnr],
        ecppack: [...bridgeLogsBufferRef.current.ecppack],
        openFPGALoader: [...bridgeLogsBufferRef.current.openFPGALoader],
      };

      setRunningStage(null);

      if (payload.action === 'detect') {
        setDetecting(false);
        const detLogs = logs.openFPGALoader;
        setDetectResult({
          success: payload.success,
          status: payload.success ? 'detected_ecp5' : 'not_detected',
          idcodes: [],
          expectedIdcode: '0x41111043',
          deviceCount: payload.success ? 1 : 0,
          command: 'openFPGALoader --detect (Local Bridge)',
          logs: detLogs,
          hints: payload.error
            ? [{ code: 'jtag_not_detected', severity: 'error', title: 'Local Bridge JTAG Detect Failed', detail: payload.error }]
            : [],
        });
        pendingBridgeContextRef.current = null;
        return;
      }

      if (
        payload.action === 'verify' ||
        payload.action === 'synthesis' ||
        payload.action === 'pnr' ||
        payload.action === 'bitstream'
      ) {
        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
        const stageAction = payload.action;

        updateProjectById(
          targetProjId,
          (p) => {
            const mergedLogs = {
              yosys: logs.yosys.length > 0 ? logs.yosys : p.buildReport.logs.yosys,
              nextpnr:
                stageAction === 'synthesis'
                  ? []
                  : logs.nextpnr.length > 0
                  ? logs.nextpnr
                  : p.buildReport.logs.nextpnr,
              ecppack:
                stageAction === 'synthesis' || stageAction === 'pnr'
                  ? []
                  : logs.ecppack.length > 0
                  ? logs.ecppack
                  : p.buildReport.logs.ecppack,
              openFPGALoader:
                stageAction === 'synthesis' || stageAction === 'pnr'
                  ? p.buildReport.logs.openFPGALoader
                  : logs.openFPGALoader.length > 0
                  ? logs.openFPGALoader
                  : p.buildReport.logs.openFPGALoader,
            };
            const metrics = parseToolchainLogs(
              mergedLogs.yosys,
              mergedLogs.nextpnr,
              payload.bitstreamBytes || (stageAction === 'bitstream' || stageAction === 'verify' ? 0 : p.buildReport.bitstreamBytes),
              targetFreq
            );
            const prevStates = deriveStageStates(p.buildReport);
            const nextStates: Record<PipelineStageId, PipelineStageStatus> = {
              synthesis:
                stageAction === 'synthesis'
                  ? payload.success
                    ? 'success'
                    : 'error'
                  : logs.yosys.length > 0 || payload.success
                  ? 'success'
                  : prevStates.synthesis,
              pnr:
                stageAction === 'synthesis'
                  ? 'idle'
                  : stageAction === 'pnr'
                  ? payload.success
                    ? 'success'
                    : 'error'
                  : logs.nextpnr.length > 0 || payload.success
                  ? 'success'
                  : prevStates.pnr,
              bitstream:
                stageAction === 'synthesis' || stageAction === 'pnr'
                  ? 'idle'
                  : payload.success
                  ? 'success'
                  : 'error',
              flash: stageAction === 'synthesis' || stageAction === 'pnr' ? 'idle' : prevStates.flash,
            };

            return {
              ...p,
              buildReport: {
                ...p.buildReport,
                status: payload.success ? 'success' : 'error',
                runner: 'local-bridge',
                lastRunAt: nowStr,
                stageStates: nextStates,
                targetFreqMhz: targetFreq,
                achievedFreqMhz: stageAction === 'synthesis' ? 0 : metrics.achievedFreqMhz,
                lutsUsed: metrics.lutsUsed,
                ebrUsed: metrics.ebrUsed,
                pllUsed: metrics.pllUsed,
                wnsNs: stageAction === 'synthesis' ? 0 : metrics.wnsNs,
                tnsNs: stageAction === 'synthesis' ? 0 : metrics.tnsNs,
                bitstreamBytes:
                  stageAction === 'synthesis' || stageAction === 'pnr'
                    ? 0
                    : metrics.bitstreamBytes,
                criticalPaths: stageAction === 'synthesis' ? [] : metrics.criticalPaths,
                diagnostics: ctx?.diagnostics || p.buildReport.diagnostics || [],
                logs: mergedLogs,
              },
            };
          },
          payload.success
            ? `${stageAction.toUpperCase()} completed via Local Bridge.`
            : `${stageAction.toUpperCase()} failed: ${payload.error || 'review stage logs.'}`
        );

        const metricsForJob = parseToolchainLogs(logs.yosys, logs.nextpnr, payload.bitstreamBytes || 0, targetFreq);
        await recordBuildJob(targetProjId, {
          action: stageAction,
          runner: 'local-bridge',
          status: payload.success ? 'success' : 'error',
          targetFreqMhz: targetFreq,
          achievedFreqMhz: metricsForJob.achievedFreqMhz || null,
          lutsUsed: metricsForJob.lutsUsed,
          ebrUsed: metricsForJob.ebrUsed,
          pllUsed: metricsForJob.pllUsed,
          wnsNs: metricsForJob.wnsNs,
          tnsNs: metricsForJob.tnsNs,
          bitstreamBytes: payload.bitstreamBytes ?? null,
          logs,
        });
      } else if (payload.action === 'flash') {
        updateProjectById(
          targetProjId,
          (p) => ({
            ...p,
            buildReport: {
              ...p.buildReport,
              stageStates: {
                ...deriveStageStates(p.buildReport),
                flash: payload.success ? 'success' : 'error',
              },
              logs: {
                ...p.buildReport.logs,
                openFPGALoader: logs.openFPGALoader,
              },
            },
          }),
          payload.success
            ? `Bitstream flashed to Colorlight 5A-75E (${flashOptions.mode.toUpperCase()}) via openFPGALoader.`
            : `Flash failed: ${payload.error || 'check JTAG cable & Local Bridge logs.'}`
        );

        await recordBuildJob(targetProjId, {
          action: 'flash',
          runner: 'local-bridge',
          status: payload.success ? 'success' : 'error',
          targetFreqMhz: targetFreq,
          achievedFreqMhz: null,
          lutsUsed: null,
          ebrUsed: null,
          pllUsed: null,
          wnsNs: null,
          tnsNs: null,
          bitstreamBytes: payload.bitstreamBytes ?? null,
          logs,
        });
      }

      pendingBridgeContextRef.current = null;
    },
    [activeProject.buildReport.targetFreqMhz, activeProject.id, flashOptions.mode, recordBuildJob, updateProjectById]
  );

  const handleBridgeDoneRef = useRef(handleBridgeDone);
  handleBridgeDoneRef.current = handleBridgeDone;

  const handleConnectBridge = (url: string) => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setBridge((b) => ({ ...b, url, connecting: true, lastError: undefined }));
    const ws = connectLocalBridge(
      url,
      (connected, info) => {
        setBridge((b) => ({
          ...b,
          connected,
          connecting: false,
          toolchainVersions: info?.versions || b.toolchainVersions,
          lastError: info?.error,
        }));
        if (connected) {
          setConsoleMsg(`Local Bridge connected on ${url}.`);
        } else if (info?.error) {
          setConsoleMsg(info.error);
        }
      },
      (stage, line) => {
        bridgeLogsBufferRef.current[stage].push(line);
        const targetId = pendingBridgeContextRef.current?.projectId || activeProject.id;
        updateProjectById(targetId, (p) => ({
          ...p,
          buildReport: {
            ...p.buildReport,
            logs: {
              ...p.buildReport.logs,
              [stage]: [...(p.buildReport.logs[stage] || []), line],
            },
          },
        }));
      },
      (donePayload) => {
        handleBridgeDoneRef.current(donePayload);
      }
    );
    wsRef.current = ws;
  };

  const handleDisconnectBridge = () => {
    wsRef.current?.close();
    wsRef.current = null;
    setBridge((b) => ({ ...b, connected: false, connecting: false }));
    setConsoleMsg('Local Bridge disconnected. Browser Pre-Flight mode active.');
  };

  const ensureProjectPersisted = useCallback(async (proj: FpgaProject) => {
    try {
      await fetch(`/api/projects/${encodeURIComponent(proj.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(proj),
      });
      lastSavedSigsRef.current.set(proj.id, JSON.stringify(proj));
    } catch {
      // Non-fatal fallback
    }
  }, []);

  const handleRefreshDoctor = useCallback(async () => {
    try {
      const res = await fetch('/api/toolchain/doctor');
      if (res.ok) {
        const doctor = (await res.json()) as ToolchainDoctorReport;
        setBridge((b) => ({
          ...b,
          hostToolchainAvailable: doctor.available,
          toolchainVersions: doctor.versions,
          doctor,
        }));
      }
    } catch {
      // Ignore network error
    }
  }, []);

  const handleRunDetect = useCallback(async () => {
    setDetecting(true);
    setDetectResult(null);

    if (bridge.connected && wsRef.current?.readyState === WebSocket.OPEN) {
      bridgeLogsBufferRef.current.openFPGALoader = [];
      wsRef.current.send(
        JSON.stringify({
          action: 'detect',
          projectId: activeProject.id,
          cable: flashOptions.cable,
          freqHz: flashOptions.freqHz ?? 100000,
          pins: flashOptions.pins?.trim() || undefined,
          cableIndex: flashOptions.cableIndex ?? undefined,
          icestudioCompat: Boolean(flashOptions.icestudioCompat),
        })
      );
      return;
    }

    try {
      const res = await fetch('/api/toolchain/detect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cable: flashOptions.cable,
          freqHz: flashOptions.freqHz ?? 100000,
          pins: flashOptions.pins?.trim() || undefined,
          cableIndex: flashOptions.cableIndex ?? undefined,
          icestudioCompat: Boolean(flashOptions.icestudioCompat),
        }),
      });
      const data = (await res.json()) as JtagDetectResult & { error?: string };
      if (!res.ok && data.error && !data.status) {
        setDetectResult({
          success: false,
          status: 'not_detected',
          idcodes: [],
          expectedIdcode: '0x41111043',
          deviceCount: 0,
          command: 'openFPGALoader --detect',
          logs: [data.error],
          hints: [{ code: 'detect_error', severity: 'error', title: 'Invalid Detect Settings', detail: data.error }],
        });
      } else {
        setDetectResult(data);
        updateActiveProject((p) => ({
          ...p,
          buildReport: {
            ...p.buildReport,
            hardwareHints: data.hints,
            logs: { ...p.buildReport.logs, openFPGALoader: data.logs || [] },
          },
        }), data.success ? 'JTAG ECP5 (0x41111043) detected!' : `JTAG detect status: ${data.status}`);
      }
    } catch {
      setDetectResult({
        success: false,
        status: 'toolchain_missing',
        idcodes: [],
        expectedIdcode: '0x41111043',
        deviceCount: 0,
        command: 'openFPGALoader --detect',
        logs: ['Failed to reach /api/toolchain/detect.'],
        hints: [{ code: 'toolchain_missing', severity: 'error', title: 'Server Unreachable', detail: 'Start backend server or connect Local Bridge.' }],
      });
    } finally {
      setDetecting(false);
    }
  }, [activeProject.id, bridge.connected, flashOptions, updateActiveProject]);

  const consumeToolchainStream = useCallback(
    async <T,>(
      res: Response,
      projectId: string,
      onEvent?: {
        onLog?: (tool: 'yosys' | 'nextpnr' | 'ecppack' | 'openFPGALoader', lines: string[]) => void;
        onStage?: (stage: PipelineStageId, status: PipelineStageStatus) => void;
      }
    ): Promise<T | null> => {
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/x-ndjson') || !res.body) {
        return (await res.json()) as T;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let donePayload: T | null = null;

      // Batch rapid bursts (e.g. Yosys 1400 lines) smoothly every ~30ms so UI renders line-by-line fluidly
      const pendingByTool: Record<'yosys' | 'nextpnr' | 'ecppack' | 'openFPGALoader', string[]> = {
        yosys: [],
        nextpnr: [],
        ecppack: [],
        openFPGALoader: [],
      };
      let flushTimer: number | null = null;

      const flushPendingLogs = () => {
        if (flushTimer !== null) {
          window.clearTimeout(flushTimer);
          flushTimer = null;
        }
        const tools: Array<'yosys' | 'nextpnr' | 'ecppack' | 'openFPGALoader'> = [
          'yosys',
          'nextpnr',
          'ecppack',
          'openFPGALoader',
        ];
        const snapshot: Partial<FpgaProject['buildReport']['logs']> = {};
        let hasAny = false;
        for (const t of tools) {
          if (pendingByTool[t].length > 0) {
            snapshot[t] = [...pendingByTool[t]];
            onEvent?.onLog?.(t, snapshot[t]!);
            pendingByTool[t].length = 0;
            hasAny = true;
          }
        }
        if (!hasAny) return;
        updateProjectById(projectId, (p) => ({
          ...p,
          buildReport: {
            ...p.buildReport,
            logs: {
              yosys: snapshot.yosys ? [...(p.buildReport.logs.yosys || []), ...snapshot.yosys] : p.buildReport.logs.yosys,
              nextpnr: snapshot.nextpnr
                ? [...(p.buildReport.logs.nextpnr || []), ...snapshot.nextpnr]
                : p.buildReport.logs.nextpnr,
              ecppack: snapshot.ecppack
                ? [...(p.buildReport.logs.ecppack || []), ...snapshot.ecppack]
                : p.buildReport.logs.ecppack,
              openFPGALoader: snapshot.openFPGALoader
                ? [...(p.buildReport.logs.openFPGALoader || []), ...snapshot.openFPGALoader]
                : p.buildReport.logs.openFPGALoader,
            },
          },
        }));
      };

      const scheduleFlush = () => {
        if (flushTimer !== null) return;
        flushTimer = window.setTimeout(flushPendingLogs, 30);
      };

      const processLine = (rawLine: string) => {
        const trimmed = rawLine.trim();
        if (!trimmed) return;
        try {
          const evt = JSON.parse(trimmed) as
            | { type: 'log'; tool: 'yosys' | 'nextpnr' | 'ecppack' | 'openFPGALoader'; line: string }
            | { type: 'stage'; stage: PipelineStageId; status: PipelineStageStatus }
            | { type: 'done'; payload: T };
          if (evt.type === 'log') {
            pendingByTool[evt.tool].push(evt.line);
            scheduleFlush();
          } else if (evt.type === 'stage') {
            flushPendingLogs();
            onEvent?.onStage?.(evt.stage, evt.status);
          } else if (evt.type === 'done') {
            flushPendingLogs();
            donePayload = evt.payload;
          }
        } catch {
          // Ignore malformed partial chunk
        }
      };

      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split('\n');
          buffer = parts.pop() ?? '';
          for (let i = 0; i < parts.length; i++) {
            processLine(parts[i]);
          }
        }
        buffer += decoder.decode();
        if (buffer.trim()) {
          processLine(buffer);
        }
        flushPendingLogs();
      } finally {
        if (flushTimer !== null) {
          window.clearTimeout(flushTimer);
          flushTimer = null;
        }
      }

      return donePayload;
    },
    [updateProjectById]
  );

  const handleFlash = async () => {
    setCanvasDockTab('flash');
    const preflight = verifyProjectPreflight(activeProject, customIpBlocks);
    if (!preflight.passed) {
      updateActiveProject((p) => ({
        ...p,
        buildReport: {
          ...p.buildReport,
          status: 'error',
          stageStates: {
            ...deriveStageStates(p.buildReport),
            flash: 'error',
          },
          diagnostics: preflight.diagnostics,
          logs: {
            ...p.buildReport.logs,
            yosys: preflight.yosysLines,
            nextpnr: preflight.nextpnrLines,
            openFPGALoader: ['[ERROR] Flash aborted: fix RTL / LPF Pre-Flight errors in Synthesis / Place & Route first.'],
          },
        },
      }), 'Cannot flash: schematic has Pre-Flight errors. Fix diagnostics first.');
      if (activeView !== 'canvas') setActiveView('timing-logs');
      return;
    }

    const board = COLORLIGHT_BOARDS[activeProject.boardRevision];

    if (bridge.connected && wsRef.current?.readyState === WebSocket.OPEN) {
      setRunningStage('flash');
      bridgeLogsBufferRef.current.openFPGALoader = [];
      pendingBridgeContextRef.current = {
        projectId: activeProject.id,
        targetFreqMhz: preflight.targetFreqMhz,
        diagnostics: preflight.diagnostics,
      };
      updateActiveProject(
        (p) => ({
          ...p,
          buildReport: {
            ...p.buildReport,
            stageStates: {
              ...deriveStageStates(p.buildReport),
              flash: 'running',
            },
            logs: { ...p.buildReport.logs, openFPGALoader: [] },
          },
        }),
        `Flashing ${activeProject.filename} (${flashOptions.mode.toUpperCase()}) via openFPGALoader...`
      );
      wsRef.current.send(
        JSON.stringify({
          action: 'flash',
          projectId: activeProject.id,
          mode: flashOptions.mode,
          cable: flashOptions.cable,
          freqHz: flashOptions.freqHz ?? 100000,
          pins: flashOptions.pins?.trim() || undefined,
          cableIndex: flashOptions.cableIndex ?? undefined,
          icestudioCompat: Boolean(flashOptions.icestudioCompat),
          package: board.package,
          speedGrade: board.speedGrade,
          freq: preflight.targetFreqMhz,
          files: buildProjectSourceBundle(activeProject, customIpBlocks),
        })
      );
      return;
    }

    if (bridge.hostToolchainAvailable) {
      setRunningStage('flash');
      updateActiveProject((p) => ({
        ...p,
        buildReport: {
          ...p.buildReport,
          stageStates: {
            ...deriveStageStates(p.buildReport),
            flash: 'running',
          },
          logs: { ...p.buildReport.logs, openFPGALoader: [] },
        },
      }), `Streaming Flash (${flashOptions.mode.toUpperCase()}) for ${activeProject.filename}...`);
      try {
        await ensureProjectPersisted(activeProject);
        // Ensure bitstream exists first if user jumped straight to Flash
        if ((activeProject.buildReport.stageStates?.bitstream ?? 'idle') !== 'success') {
          const bitRes = await fetch('/api/toolchain/stage', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
            body: JSON.stringify({
              stage: 'bitstream',
              projectId: activeProject.id,
              freq: preflight.targetFreqMhz,
              pkg: board.package,
              speedGrade: board.speedGrade,
              files: preflight.generatedFiles,
              stream: true,
            }),
          });
          const bitData = await consumeToolchainStream<{
            success?: boolean;
            metrics?: ReturnType<typeof parseToolchainLogs>;
            logs?: FpgaProject['buildReport']['logs'];
          }>(bitRes, activeProject.id, {
            onStage: (s, st) => {
              if (st === 'running') setCanvasDockTab(s);
              updateActiveProject((p) => ({
                ...p,
                buildReport: {
                  ...p.buildReport,
                  stageStates: { ...deriveStageStates(p.buildReport), [s]: st },
                },
              }));
            },
          });
          if (bitRes.ok && bitData?.logs) {
            updateActiveProject((p) => ({
              ...p,
              buildReport: {
                ...p.buildReport,
                logs: {
                  yosys: bitData.logs!.yosys.length ? bitData.logs!.yosys : p.buildReport.logs.yosys,
                  nextpnr: bitData.logs!.nextpnr.length ? bitData.logs!.nextpnr : p.buildReport.logs.nextpnr,
                  ecppack: bitData.logs!.ecppack.length ? bitData.logs!.ecppack : p.buildReport.logs.ecppack,
                  openFPGALoader: p.buildReport.logs.openFPGALoader,
                },
                bitstreamBytes: bitData.metrics?.bitstreamBytes || p.buildReport.bitstreamBytes,
                stageStates: {
                  ...deriveStageStates(p.buildReport),
                  synthesis: 'success',
                  pnr: 'success',
                  bitstream: bitData.success ? 'success' : 'error',
                },
              },
            }));
            if (!bitData.success) {
              setRunningStage(null);
              return;
            }
          }
        }

        setCanvasDockTab('flash');
        const res = await fetch('/api/toolchain/flash', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
          body: JSON.stringify({
            projectId: activeProject.id,
            mode: flashOptions.mode,
            cable: flashOptions.cable,
            freqHz: flashOptions.freqHz ?? 100000,
            pins: flashOptions.pins?.trim() || undefined,
            cableIndex: flashOptions.cableIndex ?? undefined,
            icestudioCompat: Boolean(flashOptions.icestudioCompat),
            stream: true,
          }),
        });
        const data = await consumeToolchainStream<{
          success?: boolean;
          error?: string;
          logs?: string[];
          hints?: DiagnosticHint[];
        }>(res, activeProject.id, {
          onStage: (s, st) => {
            updateActiveProject((p) => ({
              ...p,
              buildReport: {
                ...p.buildReport,
                stageStates: { ...deriveStageStates(p.buildReport), [s]: st },
              },
            }));
          },
        });
        if (res.ok && data) {
          updateActiveProject((p) => ({
            ...p,
            buildReport: {
              ...p.buildReport,
              stageStates: {
                ...deriveStageStates(p.buildReport),
                flash: data.success ? 'success' : 'error',
              },
              hardwareHints: data.hints || [],
              logs: { ...p.buildReport.logs, openFPGALoader: data.logs || [] },
            },
          }), data.success ? 'Hardware flash complete.' : 'Hardware flash failed — inspect Flash Log.');
          await refreshBuildJobs(activeProject.id);
          setRunningStage(null);
          return;
        }
        if (data?.error) {
          updateActiveProject((p) => ({
            ...p,
            buildReport: {
              ...p.buildReport,
              stageStates: {
                ...deriveStageStates(p.buildReport),
                flash: 'error',
              },
              hardwareHints: data.hints || [
                { code: 'flash_precondition', severity: 'error', title: 'Flash Precondition Failed', detail: data.error! },
              ],
              logs: { ...p.buildReport.logs, openFPGALoader: [`[ERROR] ${data.error}`] },
            },
          }), data.error);
          setRunningStage(null);
          return;
        }
      } catch {
        setRunningStage(null);
      }
    }

    updateActiveProject((p) => ({
      ...p,
      buildReport: {
        ...p.buildReport,
        logs: {
          ...p.buildReport.logs,
          openFPGALoader: [
            '[INFO] Local Bridge (ws://127.0.0.1:8765) is not connected and Host openFPGALoader was not found.',
            `[INFO] CLI Command for ${activeProject.filename}: openFPGALoader -b colorlight-5a-75e ${flashOptions.mode === 'flash' ? '-f ' : ''}design.bit`,
            '[INFO] Connect Local Bridge in the modal to flash directly over JTAG.',
          ],
        },
      },
    }), 'Local Bridge not connected — opening Bridge setup to run openFPGALoader.');
    setBridgeModalOpen(true);
  };

  const handleRunStage = async (stage: PipelineStageId) => {
    if (stage === 'flash') {
      await handleFlash();
      return;
    }

    setRunningStage(stage);
    setCanvasDockTab(stage);
    const stageLabels: Record<'synthesis' | 'pnr' | 'bitstream', string> = {
      synthesis: 'Synthesis (Yosys)',
      pnr: 'Place & Route (nextpnr-ecp5)',
      bitstream: 'Generate Bitstream (ecppack)',
    };
    setConsoleMsg(`Running ${stageLabels[stage]} for ${activeProject.filename}...`);

    const preflight = verifyProjectPreflight(activeProject, customIpBlocks);
    const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

    if (!preflight.passed) {
      const errCount = preflight.diagnostics.filter((d) => d.severity === 'error').length;
      const errLogs: FpgaProject['buildReport']['logs'] = {
        yosys: preflight.yosysLines,
        nextpnr: stage === 'synthesis' ? [] : preflight.nextpnrLines,
        ecppack:
          stage === 'bitstream'
            ? ['[ERROR] Bitstream generation skipped because RTL/LPF Pre-Flight reported errors.']
            : [],
        openFPGALoader: [],
      };
      const prevStates = deriveStageStates(activeProject.buildReport);
      const nextStates: Record<PipelineStageId, PipelineStageStatus> = {
        synthesis: stage === 'synthesis' ? 'error' : preflight.yosysLines.some((l) => l.includes('[ERROR]')) ? 'error' : prevStates.synthesis,
        pnr: stage === 'synthesis' ? 'idle' : stage === 'pnr' || stage === 'bitstream' ? 'error' : prevStates.pnr,
        bitstream: stage === 'bitstream' ? 'error' : 'idle',
        flash: 'idle',
      };
      updateActiveProject(
        (p) => ({
          ...p,
          buildReport: {
            ...p.buildReport,
            status: 'error',
            runner: 'preflight',
            lastRunAt: nowStr,
            stageStates: nextStates,
            targetFreqMhz: preflight.targetFreqMhz,
            achievedFreqMhz: 0,
            lutsUsed: preflight.estimatedLuts,
            ebrUsed: preflight.estimatedEbrs,
            pllUsed: preflight.estimatedPlls,
            wnsNs: 0,
            tnsNs: 0,
            bitstreamBytes: 0,
            criticalPaths: [],
            diagnostics: preflight.diagnostics,
            logs: errLogs,
          },
        }),
        `${stageLabels[stage]} failed with ${errCount} Pre-Flight error(s).`
      );
      await recordBuildJob(activeProject.id, {
        action: stage,
        runner: 'preflight',
        status: 'error',
        targetFreqMhz: preflight.targetFreqMhz,
        achievedFreqMhz: null,
        lutsUsed: preflight.estimatedLuts,
        ebrUsed: preflight.estimatedEbrs,
        pllUsed: preflight.estimatedPlls,
        wnsNs: null,
        tnsNs: null,
        bitstreamBytes: null,
        logs: errLogs,
      });
      setRunningStage(null);
      if (activeView !== 'canvas') setActiveView('timing-logs');
      return;
    }

    const board = COLORLIGHT_BOARDS[activeProject.boardRevision];

    // Path A: Local Bridge WebSocket connected on workstation
    if (bridge.connected && wsRef.current?.readyState === WebSocket.OPEN) {
      bridgeLogsBufferRef.current = { yosys: [], nextpnr: [], ecppack: [], openFPGALoader: [] };
      pendingBridgeContextRef.current = {
        projectId: activeProject.id,
        targetFreqMhz: preflight.targetFreqMhz,
        diagnostics: preflight.diagnostics,
      };
      updateActiveProject(
        (p) => {
          const curStates = deriveStageStates(p.buildReport);
          return {
            ...p,
            buildReport: {
              ...p.buildReport,
              status: 'running',
              runner: 'local-bridge',
              stageStates: {
                synthesis: stage === 'synthesis' ? 'running' : curStates.synthesis,
                pnr: stage === 'pnr' ? 'running' : stage === 'synthesis' ? 'idle' : curStates.pnr,
                bitstream: stage === 'bitstream' ? 'running' : 'idle',
                flash: 'idle',
              },
              diagnostics: preflight.diagnostics,
              logs: {
                yosys: stage === 'synthesis' ? [] : p.buildReport.logs.yosys,
                nextpnr: stage === 'pnr' ? [] : stage === 'synthesis' ? [] : p.buildReport.logs.nextpnr,
                ecppack: stage === 'bitstream' ? [] : [],
                openFPGALoader: stage === 'bitstream' ? [] : p.buildReport.logs.openFPGALoader,
              },
            },
          };
        },
        `Streaming ${stageLabels[stage]} over Local Bridge...`
      );
      wsRef.current.send(
        JSON.stringify({
          action: stage,
          projectId: activeProject.id,
          package: board.package,
          speedGrade: board.speedGrade,
          freq: preflight.targetFreqMhz,
          files: preflight.generatedFiles,
        })
      );
      return;
    }

    // Path B: Server Host Toolchain available (live NDJSON streaming)
    if (bridge.hostToolchainAvailable) {
      updateActiveProject((p) => {
        const curStates = deriveStageStates(p.buildReport);
        return {
          ...p,
          buildReport: {
            ...p.buildReport,
            status: 'running',
            runner: 'host-toolchain',
            stageStates: {
              synthesis: stage === 'synthesis' ? 'running' : curStates.synthesis,
              pnr: stage === 'pnr' ? 'running' : stage === 'synthesis' ? 'idle' : curStates.pnr,
              bitstream: stage === 'bitstream' ? 'running' : 'idle',
              flash: 'idle',
            },
            diagnostics: preflight.diagnostics,
            logs: {
              yosys: stage === 'synthesis' ? [] : p.buildReport.logs.yosys,
              nextpnr: stage === 'pnr' || stage === 'synthesis' ? [] : p.buildReport.logs.nextpnr,
              ecppack: stage === 'bitstream' || stage === 'pnr' || stage === 'synthesis' ? [] : p.buildReport.logs.ecppack,
              openFPGALoader: stage === 'bitstream' ? [] : p.buildReport.logs.openFPGALoader,
            },
          },
        };
      }, `Streaming ${stageLabels[stage]} on Host Toolchain...`);

      try {
        await ensureProjectPersisted(activeProject);
        const res = await fetch('/api/toolchain/stage', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
          body: JSON.stringify({
            stage,
            projectId: activeProject.id,
            freq: preflight.targetFreqMhz,
            pkg: board.package,
            speedGrade: board.speedGrade,
            files: preflight.generatedFiles,
            stream: true,
          }),
        });
        const data = await consumeToolchainStream<{
          success?: boolean;
          error?: string;
          hints?: DiagnosticHint[];
          metrics?: ReturnType<typeof parseToolchainLogs>;
          logs?: FpgaProject['buildReport']['logs'];
        }>(res, activeProject.id, {
          onStage: (s, st) => {
            if (st === 'running') {
              setRunningStage(s);
              setCanvasDockTab(s);
            }
            updateActiveProject((p) => ({
              ...p,
              buildReport: {
                ...p.buildReport,
                stageStates: { ...deriveStageStates(p.buildReport), [s]: st },
              },
            }));
          },
        });
        if (res.ok && data?.metrics && data.logs) {
          updateActiveProject(
            (p) => {
              const prevStates = deriveStageStates(p.buildReport);
              const mergedLogs: FpgaProject['buildReport']['logs'] = {
                yosys: data.logs!.yosys.length > 0 ? data.logs!.yosys : p.buildReport.logs.yosys,
                nextpnr:
                  stage === 'synthesis'
                    ? []
                    : data.logs!.nextpnr.length > 0
                    ? data.logs!.nextpnr
                    : p.buildReport.logs.nextpnr,
                ecppack:
                  stage === 'synthesis' || stage === 'pnr'
                    ? []
                    : data.logs!.ecppack.length > 0
                    ? data.logs!.ecppack
                    : p.buildReport.logs.ecppack,
                openFPGALoader:
                  data.logs!.openFPGALoader.length > 0
                    ? data.logs!.openFPGALoader
                    : p.buildReport.logs.openFPGALoader,
              };
              const nextStates: Record<PipelineStageId, PipelineStageStatus> = {
                synthesis:
                  stage === 'synthesis'
                    ? data.success
                      ? 'success'
                      : 'error'
                    : data.logs!.yosys.length > 0
                    ? data.success || data.logs!.nextpnr.length > 0
                      ? 'success'
                      : 'error'
                    : prevStates.synthesis,
                pnr:
                  stage === 'synthesis'
                    ? 'idle'
                    : stage === 'pnr'
                    ? data.success
                      ? 'success'
                      : 'error'
                    : data.logs!.nextpnr.length > 0 || data.success
                    ? 'success'
                    : prevStates.pnr,
                bitstream:
                  stage === 'synthesis' || stage === 'pnr'
                    ? 'idle'
                    : data.success
                    ? 'success'
                    : 'error',
                flash: stage === 'synthesis' || stage === 'pnr' ? 'idle' : prevStates.flash,
              };
              return {
                ...p,
                buildReport: {
                  ...p.buildReport,
                  status: data.success ? 'success' : 'error',
                  runner: 'host-toolchain',
                  lastRunAt: nowStr,
                  stageStates: nextStates,
                  targetFreqMhz: preflight.targetFreqMhz,
                  achievedFreqMhz: stage === 'synthesis' ? 0 : data.metrics!.achievedFreqMhz,
                  lutsUsed: data.metrics!.lutsUsed || p.buildReport.lutsUsed,
                  ebrUsed: data.metrics!.ebrUsed,
                  pllUsed: data.metrics!.pllUsed,
                  wnsNs: stage === 'synthesis' ? 0 : data.metrics!.wnsNs,
                  tnsNs: stage === 'synthesis' ? 0 : data.metrics!.tnsNs,
                  bitstreamBytes: stage === 'bitstream' ? data.metrics!.bitstreamBytes : 0,
                  criticalPaths: stage === 'synthesis' ? [] : data.metrics!.criticalPaths,
                  diagnostics: preflight.diagnostics,
                  hardwareHints: data.hints || [],
                  logs: mergedLogs,
                },
              };
            },
            data.success
              ? `${stageLabels[stage]} succeeded on Host Toolchain.`
              : `${stageLabels[stage]} failed — check stage logs.`
          );
          await refreshBuildJobs(activeProject.id);
          setRunningStage(null);
          return;
        }
      } catch {
        // Fall through to honest pre-flight report
      }
    }

    // Path C: Honest Browser Pre-Flight Mode per stage
    const existingLogs = activeProject.buildReport.logs;
    const prevStates = deriveStageStates(activeProject.buildReport);

    const preflightLogs: FpgaProject['buildReport']['logs'] = {
      yosys: preflight.yosysLines,
      nextpnr: stage === 'synthesis' ? [] : preflight.nextpnrLines,
      ecppack:
        stage === 'bitstream'
          ? [
              `[PRE-FLIGHT] RTL & LPF verified cleanly for ${activeProject.filename} (${activeProject.boardRevision}).`,
              '[INFO] Binary design.bit packing requires OSS CAD Suite (ecppack) on Host or Local Bridge (ws://127.0.0.1:8765).',
              '[INFO] CLI equivalent: ecppack --compress --freq 62.0 design.config design.bit',
              '[INFO] Or click Export ZIP and run "make design.bit" locally.',
            ]
          : stage === 'pnr' || stage === 'synthesis'
          ? []
          : existingLogs.ecppack,
      openFPGALoader:
        stage === 'synthesis' || stage === 'pnr'
          ? existingLogs.openFPGALoader
          : [
              `[INFO] After generating design.bit, click Flash or run: openFPGALoader -c ft2232 --fpga-part LFE5U-25F-6BG256C --freq 100000 design.bit`,
            ],
    };

    const nextStageStates: Record<PipelineStageId, PipelineStageStatus> = {
      synthesis: 'preflight',
      pnr: stage === 'synthesis' ? 'idle' : 'preflight',
      bitstream: stage === 'bitstream' ? 'preflight' : 'idle',
      flash: stage === 'synthesis' || stage === 'pnr' ? 'idle' : prevStates.flash,
    };

    updateActiveProject(
      (p) => ({
        ...p,
        buildReport: {
          ...p.buildReport,
          status: 'success',
          runner: 'preflight',
          lastRunAt: nowStr,
          stageStates: nextStageStates,
          targetFreqMhz: preflight.targetFreqMhz,
          achievedFreqMhz: 0,
          lutsUsed: preflight.estimatedLuts,
          ebrUsed: preflight.estimatedEbrs,
          pllUsed: preflight.estimatedPlls,
          wnsNs: 0,
          tnsNs: 0,
          bitstreamBytes: 0,
          criticalPaths: [],
          diagnostics: preflight.diagnostics,
          hardwareHints: bridge.doctor?.hints || [],
          logs: preflightLogs,
        },
      }),
      stage === 'bitstream'
        ? 'Pre-Flight Bitstream Check OK. Connect Local Bridge or Export ZIP + make to emit design.bit.'
        : `${stageLabels[stage]} Pre-Flight PASS (${preflight.estimatedLuts} est. LUTs).`
    );

    await recordBuildJob(activeProject.id, {
      action: stage,
      runner: 'preflight',
      status: 'success',
      targetFreqMhz: preflight.targetFreqMhz,
      achievedFreqMhz: null,
      lutsUsed: preflight.estimatedLuts,
      ebrUsed: preflight.estimatedEbrs,
      pllUsed: preflight.estimatedPlls,
      wnsNs: null,
      tnsNs: null,
      bitstreamBytes: null,
      logs: preflightLogs,
    });

    setRunningStage(null);
  };

  const handleRunStageForAgent = useCallback(
    async (
      stage: PipelineStageId,
      projectOverride: FpgaProject
    ): Promise<AgentPipelineStageResult> => {
      const targetProj = projectOverride;
      const preflight = verifyProjectPreflight(targetProj, customIpBlocks);
      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

      if (!preflight.passed) {
        updateProjectById(targetProj.id, (p) => ({
          ...p,
          buildReport: {
            ...p.buildReport,
            status: 'error',
            runner: 'preflight',
            lastRunAt: nowStr,
            stageStates: {
              ...deriveStageStates(p.buildReport),
              [stage]: 'error',
            },
            diagnostics: preflight.diagnostics,
            logs: {
              ...p.buildReport.logs,
              yosys: preflight.yosysLines,
              nextpnr: stage === 'synthesis' ? [] : preflight.nextpnrLines,
            },
          },
        }));
        return {
          ok: false,
          stage,
          runner: 'preflight',
          status: 'error',
          diagnostics: preflight.diagnostics,
          logTail: [...preflight.yosysLines, ...preflight.nextpnrLines].slice(-20),
          error: 'Pre-flight verification failed with RTL/LPF errors.',
        };
      }

      const board = COLORLIGHT_BOARDS[targetProj.boardRevision];
      setCanvasDockTab(stage);

      // Flash uses existing host flash endpoint when available
      if (stage === 'flash') {
        if (!bridge.hostToolchainAvailable) {
          return {
            ok: false,
            stage: 'flash',
            runner: bridge.connected ? 'local-bridge' : 'preflight',
            status: 'error',
            logTail: [
              '[INFO] Host openFPGALoader not available. Connect Local Bridge or click Flash toolbar button manually.',
            ],
            error: bridge.connected
              ? 'Local Bridge flash must be triggered via the Flash toolbar button or Confirm Flash.'
              : 'Host openFPGALoader not found. Connect Local Bridge to flash hardware.',
          };
        }

        setRunningStage('flash');
        try {
          await ensureProjectPersisted(targetProj);
          const res = await fetch('/api/toolchain/flash', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
            body: JSON.stringify({
              projectId: targetProj.id,
              mode: flashOptions.mode,
              cable: flashOptions.cable,
              freqHz: flashOptions.freqHz ?? 100000,
              pins: flashOptions.pins?.trim() || undefined,
              cableIndex: flashOptions.cableIndex ?? undefined,
              icestudioCompat: Boolean(flashOptions.icestudioCompat),
              stream: true,
            }),
          });
          const data = await consumeToolchainStream<{
            success?: boolean;
            error?: string;
            logs?: string[];
            hints?: DiagnosticHint[];
          }>(res, targetProj.id);
          const ok = Boolean(res.ok && data?.success);
          const logs = data?.logs || (data?.error ? [`[ERROR] ${data.error}`] : []);
          updateProjectById(targetProj.id, (p) => ({
            ...p,
            buildReport: {
              ...p.buildReport,
              lastRunAt: nowStr,
              stageStates: {
                ...deriveStageStates(p.buildReport),
                flash: ok ? 'success' : 'error',
              },
              hardwareHints: data?.hints || [],
              logs: { ...p.buildReport.logs, openFPGALoader: logs },
            },
          }));
          setConsoleMsg(ok ? 'AI Agent: Hardware flash complete.' : 'AI Agent: Hardware flash failed.');
          await refreshBuildJobs(targetProj.id);
          return {
            ok,
            stage: 'flash',
            runner: 'host-toolchain',
            status: ok ? 'success' : 'error',
            hints: data?.hints,
            logTail: logs.slice(-20),
            error: ok ? undefined : data?.error || 'Hardware flash failed.',
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Flash request failed.';
          return {
            ok: false,
            stage: 'flash',
            runner: 'host-toolchain',
            status: 'error',
            logTail: [`[ERROR] ${msg}`],
            error: msg,
          };
        } finally {
          setRunningStage(null);
        }
      }

      // Synthesis / PnR / Bitstream on Host Toolchain
      if (bridge.hostToolchainAvailable) {
        setRunningStage(stage);
        try {
          await ensureProjectPersisted(targetProj);
          const res = await fetch('/api/toolchain/stage', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
            body: JSON.stringify({
              stage,
              projectId: targetProj.id,
              freq: preflight.targetFreqMhz,
              pkg: board.package,
              speedGrade: board.speedGrade,
              files: preflight.generatedFiles,
              stream: true,
            }),
          });
          const data = await consumeToolchainStream<{
            success?: boolean;
            error?: string;
            hints?: DiagnosticHint[];
            metrics?: ReturnType<typeof parseToolchainLogs>;
            logs?: FpgaProject['buildReport']['logs'];
          }>(res, targetProj.id);

          if (res.ok && data?.logs) {
            const ok = Boolean(data.success);
            updateProjectById(targetProj.id, (p) => {
              const prevStates = deriveStageStates(p.buildReport);
              return {
                ...p,
                buildReport: {
                  ...p.buildReport,
                  status: ok ? 'success' : 'error',
                  runner: 'host-toolchain',
                  lastRunAt: nowStr,
                  stageStates: {
                    synthesis:
                      stage === 'synthesis'
                        ? ok
                          ? 'success'
                          : 'error'
                        : data.logs!.yosys.length > 0
                        ? ok || data.logs!.nextpnr.length > 0
                          ? 'success'
                          : 'error'
                        : prevStates.synthesis,
                    pnr:
                      stage === 'synthesis'
                        ? 'idle'
                        : stage === 'pnr'
                        ? ok
                          ? 'success'
                          : 'error'
                        : data.logs!.nextpnr.length > 0 || ok
                        ? 'success'
                        : prevStates.pnr,
                    bitstream:
                      stage === 'bitstream' ? (ok ? 'success' : 'error') : 'idle',
                    flash: stage === 'synthesis' || stage === 'pnr' ? 'idle' : prevStates.flash,
                  },
                  targetFreqMhz: preflight.targetFreqMhz,
                  achievedFreqMhz: stage === 'synthesis' ? 0 : data.metrics?.achievedFreqMhz || 0,
                  lutsUsed: data.metrics?.lutsUsed || p.buildReport.lutsUsed,
                  ebrUsed: data.metrics?.ebrUsed || 0,
                  pllUsed: data.metrics?.pllUsed || 0,
                  wnsNs: stage === 'synthesis' ? 0 : data.metrics?.wnsNs || 0,
                  tnsNs: stage === 'synthesis' ? 0 : data.metrics?.tnsNs || 0,
                  bitstreamBytes: stage === 'bitstream' ? data.metrics?.bitstreamBytes || 0 : 0,
                  criticalPaths: stage === 'synthesis' ? [] : data.metrics?.criticalPaths || [],
                  diagnostics: preflight.diagnostics,
                  hardwareHints: data.hints || [],
                  logs: {
                    yosys: data.logs!.yosys.length > 0 ? data.logs!.yosys : p.buildReport.logs.yosys,
                    nextpnr: stage === 'synthesis' ? [] : data.logs!.nextpnr.length > 0 ? data.logs!.nextpnr : p.buildReport.logs.nextpnr,
                    ecppack: stage === 'bitstream' ? data.logs!.ecppack : [],
                    openFPGALoader: data.logs!.openFPGALoader.length > 0 ? data.logs!.openFPGALoader : p.buildReport.logs.openFPGALoader,
                  },
                },
              };
            });
            setConsoleMsg(
              ok
                ? `AI Agent: ${stage} succeeded on Host Toolchain.`
                : `AI Agent: ${stage} failed — inspect logs.`
            );
            await refreshBuildJobs(targetProj.id);
            const activeLog =
              stage === 'synthesis'
                ? data.logs.yosys
                : stage === 'pnr'
                ? data.logs.nextpnr
                : data.logs.ecppack;
            return {
              ok,
              stage,
              runner: 'host-toolchain',
              status: ok ? 'success' : 'error',
              metrics: data.metrics
                ? {
                    achievedFreqMhz: data.metrics.achievedFreqMhz,
                    lutsUsed: data.metrics.lutsUsed,
                    ebrUsed: data.metrics.ebrUsed,
                    pllUsed: data.metrics.pllUsed,
                    wnsNs: data.metrics.wnsNs,
                    tnsNs: data.metrics.tnsNs,
                    bitstreamBytes: data.metrics.bitstreamBytes,
                  }
                : undefined,
              diagnostics: preflight.diagnostics,
              hints: data.hints,
              logTail: (activeLog || []).slice(-20),
              error: ok ? undefined : data.error || `${stage} failed on Host Toolchain.`,
            };
          }
        } catch {
          // Fall through to honest pre-flight report
        } finally {
          setRunningStage(null);
        }
      }

      // Honest Browser Pre-Flight Mode fallback when no host binaries are present
      const preflightLogs: FpgaProject['buildReport']['logs'] = {
        yosys: preflight.yosysLines,
        nextpnr: stage === 'synthesis' ? [] : preflight.nextpnrLines,
        ecppack:
          stage === 'bitstream'
            ? [
                `[PRE-FLIGHT] RTL & LPF verified cleanly for ${targetProj.filename} (${targetProj.boardRevision}).`,
                '[INFO] Real binary design.bit requires OSS CAD Suite (yosys/nextpnr-ecp5/ecppack) on Host or Local Bridge.',
              ]
            : [],
        openFPGALoader:
          stage === 'bitstream'
            ? [
                `[INFO] Export ZIP and run "make design.bit", or connect Local Bridge to build and flash.`,
              ]
            : [],
      };
      updateProjectById(targetProj.id, (p) => ({
        ...p,
        buildReport: {
          ...p.buildReport,
          status: 'success',
          runner: 'preflight',
          lastRunAt: nowStr,
          stageStates: {
            synthesis: 'preflight',
            pnr: stage === 'synthesis' ? 'idle' : 'preflight',
            bitstream: stage === 'bitstream' ? 'preflight' : 'idle',
            flash: 'idle',
          },
          targetFreqMhz: preflight.targetFreqMhz,
          lutsUsed: preflight.estimatedLuts,
          ebrUsed: preflight.estimatedEbrs,
          pllUsed: preflight.estimatedPlls,
          diagnostics: preflight.diagnostics,
          logs: preflightLogs,
        },
      }));
      setConsoleMsg(`AI Agent: ${stage} Pre-Flight passed (${preflight.estimatedLuts} est. LUTs).`);
      return {
        ok: true,
        stage,
        runner: 'preflight',
        status: 'preflight',
        metrics: {
          lutsUsed: preflight.estimatedLuts,
          ebrUsed: preflight.estimatedEbrs,
          pllUsed: preflight.estimatedPlls,
        },
        diagnostics: preflight.diagnostics,
        logTail: [
          ...preflightLogs.yosys,
          ...preflightLogs.nextpnr,
          ...preflightLogs.ecppack,
        ].slice(-20),
      };
    },
    [bridge.connected, bridge.hostToolchainAvailable, consumeToolchainStream, customIpBlocks, ensureProjectPersisted, flashOptions, refreshBuildJobs, updateProjectById]
  );

  const handleReplaceProjectFromAgent = useCallback(
    (next: FpgaProject, message?: string) => {
      updateProjectById(next.id, () => next);
      if (message) setConsoleMsg(message);
      setSaveStatus('dirty');
    },
    [updateProjectById]
  );

  const handleSaveCustomIp = async (block: IpBlockDefinition) => {
    const exists = customIpBlocks.some((b) => b.id === block.id);
    const url = exists ? `/api/ip-blocks/${encodeURIComponent(block.id)}` : '/api/ip-blocks';
    const method = exists ? 'PUT' : 'POST';
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(block),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to save Custom IP block.');
    }
    const saved = data.ipBlock as IpBlockDefinition;
    setCustomIpBlocks((prev) => {
      const updated = exists ? prev.map((b) => (b.id === saved.id ? saved : b)) : [saved, ...prev];
      registerCustomIpBlocks(updated);
      return updated;
    });
    setConsoleMsg(`Saved Custom IP '${saved.name}' to SQLite IP Block Library.`);
  };

  const handleDeleteCustomIp = async (blockId: string) => {
    const res = await fetch(`/api/ip-blocks/${encodeURIComponent(blockId)}`, { method: 'DELETE' });
    if (res.ok) {
      setCustomIpBlocks((prev) => {
        const updated = prev.filter((b) => b.id !== blockId);
        registerCustomIpBlocks(updated);
        return updated;
      });
      setConsoleMsg(`Deleted Custom IP '${blockId}' from SQLite.`);
    }
  };

  const handleCreateProject = async (newProj: FpgaProject) => {
    setProjects((prev) => [newProj, ...prev]);
    setActiveProjectId(newProj.id);
    setActiveView('canvas');
    setConsoleMsg(`Created project '${newProj.filename}' in SQLite.`);
    await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newProj),
    }).catch(() => {});
  };

  const handleDeleteProject = async (projectId: string) => {
    if (projects.length <= 1) return;
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, { method: 'DELETE' });
    if (res.ok) {
      const data = (await res.json()) as { activeProjectId?: string };
      setProjects((prev) => prev.filter((p) => p.id !== projectId));
      if (activeProjectId === projectId && data.activeProjectId) {
        setActiveProjectId(data.activeProjectId);
      }
      setConsoleMsg('Deleted project from SQLite workspace.');
    }
  };

  const handleAddBlockToCanvas = (block: IpBlockDefinition) => {
    const paramDefaults: Record<string, string | number | boolean> = {};
    block.parameters.forEach((p) => {
      paramDefaults[p.name] = p.defaultValue;
    });
    const count = activeProject.nodes.filter((n) => n.blockId === block.id).length + 1;
    updateActiveProject(
      (p) =>
        ensurePinForAddedNode(p, {
          id: `node_${Date.now()}`,
          blockId: block.id,
          instanceName: `${block.id}_${count}`,
          x: 340 + (p.nodes.length % 4) * 60,
          y: 140 + (p.nodes.length % 3) * 60,
          parameterValues: paramDefaults,
        }),
      `Added '${block.title}' to ${activeProject.filename} schematic.`
    );
    setActiveView('canvas');
  };

  const handleAddPllFromWizard = (pllVerilog: string, params: Record<string, number>) => {
    const existingPll = activeProject.nodes.find((n) => n.blockId === 'ecppll');
    if (existingPll) {
      updateActiveProject(
        (p) => ({
          ...p,
          nodes: p.nodes.map((n) =>
            n.id === existingPll.id
              ? { ...n, parameterValues: { ...n.parameterValues, ...params }, customVerilog: pllVerilog }
              : n
          ),
        }),
        'Updated existing ecppll block parameters & RTL from Clock Wizard.'
      );
    } else {
      updateActiveProject(
        (p) => ({
          ...p,
          nodes: [
            ...p.nodes,
            {
              id: `pll_${Date.now()}`,
              blockId: 'ecppll',
              instanceName: 'sys_clk_gen',
              x: 300,
              y: 140,
              parameterValues: params,
              customVerilog: pllVerilog,
            },
          ],
        }),
        'Generated & added ecppll IP block to Canvas.'
      );
    }
    setActiveView('canvas');
  };

  const rep = activeProject.buildReport;
  const lutPct = Math.round((rep.lutsUsed / rep.lutsTotal) * 100);
  const ebrPct = Math.round((rep.ebrUsed / rep.ebrTotal) * 100);
  const pllSolved = solveEcp5Pll(activeProject.pllConfig);
  const configuredTargetMhz = pllSolved.outputs[0]?.actualFreqMhz || rep.targetFreqMhz || 50;

  const toolbarMetricsText = (() => {
    if ((rep.runner === 'local-bridge' || rep.runner === 'host-toolchain') && rep.achievedFreqMhz > 0) {
      return `Fmax: ${rep.achievedFreqMhz.toFixed(1)} MHz | LUTs: ${lutPct}% | EBR: ${ebrPct}%`;
    }
    if (rep.runner === 'preflight' && rep.status === 'success') {
      return `Pre-Flight OK | ~${rep.lutsUsed} LUTs | Target: ${configuredTargetMhz.toFixed(1)} MHz`;
    }
    return `Target: ${configuredTargetMhz.toFixed(1)} MHz | Not Synthesized`;
  })();

  const breadcrumbText = (() => {
    switch (activeView) {
      case 'projects':
        return 'Workspace / Projects';
      case 'canvas':
        return 'Workspace / Top Level / Canvas';
      case 'pin-planner':
        return `Workspace / Pin Planner / Colorlight 5A-75E`;
      case 'pll-wizard':
        return 'Workspace / Clock / PLL Wizard / EHXPLLL';
      case 'ip-library':
        return 'Workspace / IP Block Library / Lattice ECP5-25F';
      case 'icestudio-importer':
        return 'Workspace / Icestudio Importer / .ice Converter';
      case 'timing-logs':
        return 'Workspace / Timing & Logs / nextpnr-ecp5 Report';
    }
  })();

  return (
    <div className="h-screen w-screen flex flex-col bg-[#F8FAFC] overflow-hidden select-none">
      {/* Main Middle Area: Toggleable Compact/Expanded Teal Sidebar + Workspace Viewport */}
      <div className="flex-1 flex min-h-0">
        {/* Left Navigation Sidebar */}
        <aside
          className={`${
            sidebarCollapsed ? 'w-[58px] px-1.5' : 'w-[196px] px-2'
          } bg-[#00979D] text-white flex flex-col py-2.5 shrink-0 transition-[width] duration-150 ease-out`}
        >
          <div
            className={`flex items-center mb-2 pb-2 border-b border-white/15 ${
              sidebarCollapsed ? 'justify-center' : 'justify-between px-1 gap-1.5'
            }`}
          >
            {sidebarCollapsed ? (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                title="MY FPGA STUDIO — Click to expand sidebar"
                className="flex items-center justify-center rounded-md p-0.5 hover:bg-white/15 transition-colors"
              >
                <AppLogoIcon className="w-7 h-7" />
              </button>
            ) : (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  <AppLogoIcon className="w-7 h-7 shrink-0" />
                  <span className="text-[11px] font-bold uppercase tracking-wide text-white/95 whitespace-nowrap">
                    MY FPGA STUDIO
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed(true)}
                  title="Collapse Sidebar (Icon Only)"
                  className="rounded p-1 text-white/85 hover:bg-white/15 hover:text-white transition-colors shrink-0"
                >
                  <PanelLeftClose className="w-4 h-4" />
                </button>
              </>
            )}
          </div>

          <nav className="space-y-1 flex-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveView(item.id)}
                  title={sidebarCollapsed ? item.label : undefined}
                  className={`w-full flex items-center rounded-md py-2.5 text-[13px] font-medium transition-colors whitespace-nowrap ${
                    sidebarCollapsed ? 'justify-center px-0' : 'gap-2.5 px-3 text-left'
                  } ${
                    isActive
                      ? 'bg-white/18 text-white shadow-xs'
                      : 'text-white/90 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </nav>

          <div
            className={`mt-auto pt-3 border-t border-white/15 text-[11px] text-white/80 font-mono leading-snug ${
              sidebarCollapsed ? 'text-center px-0.5' : 'px-2'
            }`}
          >
            {sidebarCollapsed ? (
              <div title="Lattice LFE5U-25F-6BG256C · Yosys + nextpnr-ecp5" className="text-[10px]">
                25F
              </div>
            ) : (
              <>
                <div>LFE5U-25F-6BG256C</div>
                <div className="text-white/65">SQLite · Yosys · nextpnr</div>
              </>
            )}
          </div>
        </aside>

        {/* Right Content Column */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          {activeView !== 'projects' && (
            <div className="h-[46px] bg-[#F4F6F7] border-b border-[#DCE0E4] px-3 flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[12.5px] font-medium text-slate-700 whitespace-nowrap truncate">
                  {breadcrumbText}
                </span>
                <span className="hidden 2xl:inline-block text-[11px] font-mono text-slate-700 bg-white border border-[#DCE0E4] rounded px-2 py-0.5 whitespace-nowrap">
                  {activeProject.filename} ({activeProject.boardRevision})
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="hidden xl:inline-block font-mono text-[11px] text-slate-600 bg-white border border-[#DCE0E4] rounded px-2 py-1 tabular-nums whitespace-nowrap">
                  {toolbarMetricsText}
                </span>

                <button
                  onClick={() => setBridgeModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded border border-[#DCE0E4] bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      bridge.connected || bridge.hostToolchainAvailable
                        ? 'bg-[#27C93F]'
                        : 'bg-amber-500'
                    }`}
                  />
                  {bridge.connected
                    ? 'Bridge: Connected'
                    : bridge.hostToolchainAvailable
                    ? 'Toolchain: Host'
                    : 'Bridge: Pre-Flight'}
                </button>

                {/* Vivado-Style 4-Stage FPGA Flow Timeline */}
                <div
                  role="group"
                  aria-label="FPGA Build & Flash Pipeline"
                  className="inline-flex items-center rounded-md border border-[#DCE0E4] bg-white p-0.5 shadow-2xs shrink-0"
                >
                  {PIPELINE_STAGES.map((stageItem, idx) => {
                    const stageStates = deriveStageStates(activeProject.buildReport);
                    const status =
                      runningStage === stageItem.id ? 'running' : stageStates[stageItem.id];
                    const isBusy = runningStage !== null;

                    const btnStyles = (() => {
                      if (status === 'running') {
                        return 'bg-[#00979D] text-white border-[#008287] shadow-xs';
                      }
                      if (status === 'success') {
                        return 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100';
                      }
                      if (status === 'preflight') {
                        return 'bg-[#00979D]/10 text-[#007B80] border-[#00979D]/30 hover:bg-[#00979D]/20';
                      }
                      if (status === 'error') {
                        return 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100';
                      }
                      if (stageItem.id === 'synthesis') {
                        return 'bg-slate-50 text-slate-800 border-slate-200 hover:border-[#00979D]/50 hover:text-[#007B80]';
                      }
                      return 'bg-white text-slate-700 border-transparent hover:bg-slate-50 hover:text-[#007B80]';
                    })();

                    return (
                      <React.Fragment key={stageItem.id}>
                        {idx > 0 && (
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 mx-0.5 shrink-0" />
                        )}
                        <button
                          type="button"
                          onClick={() => handleRunStage(stageItem.id)}
                          disabled={isBusy}
                          title={`${stageItem.step}. ${stageItem.label} — ${stageItem.tool}`}
                          className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11.5px] font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${btnStyles}`}
                        >
                          {status === 'running' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          ) : status === 'success' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          ) : status === 'preflight' ? (
                            <Check className="w-3.5 h-3.5 text-[#00979D] shrink-0" />
                          ) : status === 'error' ? (
                            <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                          ) : stageItem.id === 'flash' ? (
                            <Upload className="w-3 h-3 text-slate-500 shrink-0" />
                          ) : (
                            <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-slate-200/80 text-[9.5px] font-bold text-slate-600 shrink-0">
                              {stageItem.step}
                            </span>
                          )}
                          <span>{stageItem.label}</span>
                        </button>
                      </React.Fragment>
                    );
                  })}
                </div>

                <button
                  onClick={() => downloadProjectZip(activeProject, customIpBlocks)}
                  title="Export Verilog + LPF + Makefile + .ice ZIP bundle"
                  className="inline-flex items-center gap-1 rounded border border-[#DCE0E4] bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Archive className="w-3.5 h-3.5 text-slate-600" />
                  Export ZIP
                </button>

                <button
                  type="button"
                  onClick={() => setAiPanelOpen((v) => !v)}
                  title="Toggle Agentic AI FPGA Assistant"
                  aria-pressed={aiPanelOpen}
                  className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11.5px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    aiPanelOpen
                      ? 'bg-[#008184] text-white border-[#006F72] shadow-2xs'
                      : 'bg-white text-[#007B80] border-[#00979D]/40 hover:bg-[#00979D]/10'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  AI Agent
                </button>
              </div>
            </div>
          )}

          <div className="flex-1 flex min-h-0 overflow-hidden">
          <main className="flex-1 min-w-0 min-h-0 overflow-hidden">
            {activeView === 'projects' && (
              <ProjectsView
                projects={projects}
                activeProjectId={activeProject.id}
                onOpenProject={(id) => {
                  setActiveProjectId(id);
                  setActiveView('canvas');
                  const opened = projects.find((p) => p.id === id);
                  if (opened) {
                    setConsoleMsg(`Loaded project '${opened.filename}' (${opened.boardRevision}).`);
                  }
                }}
                onDeleteProject={handleDeleteProject}
                onOpenNewModal={() => setNewProjModalOpen(true)}
                onGoToImporter={() => setActiveView('icestudio-importer')}
              />
            )}

            {activeView === 'canvas' && (
              <CanvasWorkspaceView
                project={activeProject}
                customIpBlocks={customIpBlocks}
                onSaveCustomIp={handleSaveCustomIp}
                onUpdateProject={updateActiveProject}
                activeDockTab={canvasDockTab}
                onChangeDockTab={setCanvasDockTab}
                stageStates={deriveStageStates(activeProject.buildReport)}
                runningStage={runningStage}
                onRunStage={handleRunStage}
                onOpenPinPlanner={() => setActiveView('pin-planner')}
                saveStatus={saveStatus}
                lastSavedAt={lastSavedAt}
                onSaveNow={handleSaveProjectNow}
              />
            )}

            {activeView === 'pin-planner' && (
              <PinPlannerView
                project={activeProject}
                onUpdateProject={updateActiveProject}
              />
            )}

            {activeView === 'pll-wizard' && (
              <PllWizardView
                project={activeProject}
                onUpdateProject={updateActiveProject}
                onAddPllBlockToCanvas={handleAddPllFromWizard}
              />
            )}

            {activeView === 'ip-library' && (
              <IpLibraryView
                customIpBlocks={customIpBlocks}
                onAddBlockToCanvas={handleAddBlockToCanvas}
                onSaveCustomIp={handleSaveCustomIp}
                onDeleteCustomIp={handleDeleteCustomIp}
              />
            )}

            {activeView === 'icestudio-importer' && (
              <IcestudioImporterView
                onImportProject={(imported) => {
                  handleCreateProject(imported);
                }}
              />
            )}

            {activeView === 'timing-logs' && (
              <TimingLogsView project={activeProject} buildJobs={buildJobs} bridge={bridge} />
            )}
          </main>

          <AiAgentPanel
            open={aiPanelOpen && activeView !== 'projects'}
            onClose={() => setAiPanelOpen(false)}
            project={activeProject}
            customIpBlocks={customIpBlocks}
            bridge={bridge}
            onReplaceProject={handleReplaceProjectFromAgent}
            onRunStageForAgent={handleRunStageForAgent}
            onConfirmFlash={handleFlash}
          />
          </div>
        </div>
      </div>

      {/* Bottom Status Bar */}
      <footer className="h-[28px] bg-[#E6E8EA] border-t border-[#D1D5DB] px-4 flex items-center justify-between text-[12px] text-slate-700 shrink-0">
        <div className="truncate">
          <span className="font-semibold text-slate-900">Console:</span> {consoleMsg}
        </div>
        <div className="hidden sm:block font-mono text-[11px] text-slate-500 whitespace-nowrap ml-4">
          {activeProject.nodes.length} Blocks · {activeProject.wires.length} Nets · {activeProject.pins.length} Pins
        </div>
      </footer>

      {/* Modals */}
      <BridgeModal
        open={bridgeModalOpen}
        onClose={() => setBridgeModalOpen(false)}
        bridge={bridge}
        flashOptions={flashOptions}
        onChangeFlashOptions={setFlashOptions}
        onConnect={handleConnectBridge}
        onDisconnect={handleDisconnectBridge}
        detectResult={detectResult}
        detecting={detecting}
        onRunDetect={handleRunDetect}
        onRefreshDoctor={handleRefreshDoctor}
      />

      <NewProjectModal
        open={newProjModalOpen}
        onClose={() => setNewProjModalOpen(false)}
        onCreate={handleCreateProject}
      />
    </div>
  );
}
