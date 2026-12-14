import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Archive,
  Blocks,
  Check,
  Clock,
  Cpu,
  FolderKanban,
  FolderUp,
  LayoutGrid,
  PanelLeftClose,
  Upload,
} from 'lucide-react';
import { AppLogoIcon } from './components/AppLogoIcon';
import { INITIAL_PROJECTS } from './data/sampleProjects';
import { getIpBlock, registerCustomIpBlocks } from './data/ipCatalog';
import { COLORLIGHT_BOARDS } from './data/boards';
import {
  BridgeState,
  BuildJobRecord,
  DiagnosticHint,
  FlashOptions,
  FpgaProject,
  IpBlockDefinition,
  JtagDetectResult,
  NavView,
  ToolchainDoctorReport,
} from './types/fpga';
import {
  buildProjectSourceBundle,
  downloadProjectZip,
} from './utils/codeGenerators';
import { BridgeDonePayload, connectLocalBridge } from './utils/localBridge';
import { solveEcp5Pll } from './utils/pllSolver';
import { verifyProjectPreflight } from './utils/rtlVerifier';
import { parseToolchainLogs } from './utils/verilogParser';
import { BridgeModal } from './components/BridgeModal';
import { NewProjectModal } from './components/NewProjectModal';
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
  const [verifying, setVerifying] = useState(false);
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

  const wsRef = useRef<WebSocket | null>(null);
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
            setProjects(projData.projects);
            const targetActive =
              projData.activeProjectId &&
              projData.projects.some((p) => p.id === projData.activeProjectId)
                ? projData.activeProjectId
                : projData.projects[0].id;
            setActiveProjectId(targetActive);
            const activeObj = projData.projects.find((p) => p.id === targetActive) || projData.projects[0];
            setConsoleMsg(
              `SQLite workspace loaded (${projData.projects.length} projects). Active: ${activeObj.filename}.`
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

  // Debounced auto-save active project mutations to SQLite
  const saveTimerRef = useRef<number | null>(null);
  const lastSavedSigRef = useRef<string>('');
  useEffect(() => {
    if (!dbHydrated || !activeProject) return;
    const serialized = JSON.stringify(activeProject);
    if (serialized === lastSavedSigRef.current) return;

    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    const projectSnapshot = activeProject;
    saveTimerRef.current = window.setTimeout(() => {
      lastSavedSigRef.current = JSON.stringify(projectSnapshot);
      fetch(`/api/projects/${encodeURIComponent(projectSnapshot.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(projectSnapshot),
      }).catch(() => {});
    }, 350);

    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [dbHydrated, activeProject]);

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

      setVerifying(false);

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

      if (payload.action === 'verify') {
        const metrics = parseToolchainLogs(
          logs.yosys,
          logs.nextpnr,
          payload.bitstreamBytes || 0,
          targetFreq
        );
        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

        updateProjectById(
          targetProjId,
          (p) => ({
            ...p,
            buildReport: {
              ...p.buildReport,
              status: payload.success ? 'success' : 'error',
              runner: 'local-bridge',
              lastRunAt: nowStr,
              targetFreqMhz: targetFreq,
              achievedFreqMhz: metrics.achievedFreqMhz,
              lutsUsed: metrics.lutsUsed,
              ebrUsed: metrics.ebrUsed,
              pllUsed: metrics.pllUsed,
              wnsNs: metrics.wnsNs,
              tnsNs: metrics.tnsNs,
              bitstreamBytes: metrics.bitstreamBytes,
              criticalPaths: metrics.criticalPaths,
              diagnostics: ctx?.diagnostics || p.buildReport.diagnostics || [],
              logs,
            },
          }),
          payload.success
            ? `Hardware synthesis complete: Fmax ${metrics.achievedFreqMhz.toFixed(1)} MHz (${metrics.lutsUsed} LUT4, ${metrics.bitstreamBytes.toLocaleString()} B bitstream).`
            : `Synthesis/P&R failed: ${payload.error || 'see logs in Timing & Logs view.'}`
        );

        await recordBuildJob(targetProjId, {
          action: 'verify',
          runner: 'local-bridge',
          status: payload.success ? 'success' : 'error',
          targetFreqMhz: targetFreq,
          achievedFreqMhz: metrics.achievedFreqMhz || null,
          lutsUsed: metrics.lutsUsed,
          ebrUsed: metrics.ebrUsed,
          pllUsed: metrics.pllUsed,
          wnsNs: metrics.wnsNs,
          tnsNs: metrics.tnsNs,
          bitstreamBytes: metrics.bitstreamBytes,
          logs,
        });
      } else if (payload.action === 'flash') {
        updateProjectById(
          targetProjId,
          (p) => ({
            ...p,
            buildReport: {
              ...p.buildReport,
              logs: {
                ...p.buildReport.logs,
                openFPGALoader: logs.openFPGALoader,
              },
            },
          }),
          payload.success
            ? `Bitsteam flashed to Colorlight 5A-75E (${flashOptions.mode.toUpperCase()}) via openFPGALoader.`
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
      lastSavedSigRef.current = JSON.stringify(proj);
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

  const handleVerifyYosys = async () => {
    setVerifying(true);
    setConsoleMsg(`Running Pre-Flight Verilog/LPF check for ${activeProject.filename}...`);

    const preflight = verifyProjectPreflight(activeProject, customIpBlocks);
    const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

    if (!preflight.passed) {
      const errCount = preflight.diagnostics.filter((d) => d.severity === 'error').length;
      const logs = {
        yosys: preflight.yosysLines,
        nextpnr: preflight.nextpnrLines,
        ecppack: [],
        openFPGALoader: [],
      };
      updateActiveProject(
        (p) => ({
          ...p,
          buildReport: {
            ...p.buildReport,
            status: 'error',
            runner: 'preflight',
            lastRunAt: nowStr,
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
            logs,
          },
        }),
        `Pre-Flight failed with ${errCount} error(s). Review diagnostics in Timing & Logs.`
      );
      await recordBuildJob(activeProject.id, {
        action: 'preflight',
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
        logs,
      });
      setVerifying(false);
      setActiveView('timing-logs');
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
        (p) => ({
          ...p,
          buildReport: {
            ...p.buildReport,
            status: 'running',
            runner: 'local-bridge',
            diagnostics: preflight.diagnostics,
            logs: { yosys: [], nextpnr: [], ecppack: [], openFPGALoader: [] },
          },
        }),
        `Streaming real Yosys + nextpnr-ecp5 + ecppack build over Local Bridge...`
      );
      wsRef.current.send(
        JSON.stringify({
          action: 'verify',
          projectId: activeProject.id,
          package: board.package,
          speedGrade: board.speedGrade,
          freq: preflight.targetFreqMhz,
          files: preflight.generatedFiles,
        })
      );
      setActiveView('timing-logs');
      return;
    }

    // Path B: Server Host Toolchain available
    if (bridge.hostToolchainAvailable) {
      try {
        await ensureProjectPersisted(activeProject);
        const res = await fetch('/api/toolchain/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: activeProject.id,
            freq: preflight.targetFreqMhz,
            pkg: board.package,
            speedGrade: board.speedGrade,
            files: preflight.generatedFiles,
          }),
        });
        const data = (await res.json()) as {
          success?: boolean;
          error?: string;
          hints?: DiagnosticHint[];
          metrics?: ReturnType<typeof parseToolchainLogs>;
          logs?: FpgaProject['buildReport']['logs'];
        };
        if (res.ok && data.metrics && data.logs) {
          updateActiveProject(
            (p) => ({
              ...p,
              buildReport: {
                ...p.buildReport,
                status: data.success ? 'success' : 'error',
                runner: 'host-toolchain',
                lastRunAt: nowStr,
                targetFreqMhz: preflight.targetFreqMhz,
                achievedFreqMhz: data.metrics!.achievedFreqMhz,
                lutsUsed: data.metrics!.lutsUsed,
                ebrUsed: data.metrics!.ebrUsed,
                pllUsed: data.metrics!.pllUsed,
                wnsNs: data.metrics!.wnsNs,
                tnsNs: data.metrics!.tnsNs,
                bitstreamBytes: data.metrics!.bitstreamBytes,
                criticalPaths: data.metrics!.criticalPaths,
                diagnostics: preflight.diagnostics,
                hardwareHints: data.hints || [],
                logs: data.logs!,
              },
            }),
            data.success
              ? `Host toolchain synthesis complete (${data.metrics.achievedFreqMhz.toFixed(1)} MHz).`
              : 'Host toolchain build failed. Check logs.'
          );
          await refreshBuildJobs(activeProject.id);
          setVerifying(false);
          setActiveView('timing-logs');
          return;
        } else if (data.hints?.length || data.error) {
          updateActiveProject((p) => ({
            ...p,
            buildReport: {
              ...p.buildReport,
              hardwareHints: data.hints || [
                {
                  code: 'toolchain_missing',
                  severity: 'warning',
                  title: 'Host Toolchain Unavailable',
                  detail: data.error || 'Fell back to Browser Pre-Flight.',
                },
              ],
            },
          }));
        }
      } catch {
        // Fall through to honest pre-flight report
      }
    }

    // Path C: Honest Browser Pre-Flight Mode (no fake Fmax or fake bitstream bytes)
    const preflightLogs = {
      yosys: preflight.yosysLines,
      nextpnr: preflight.nextpnrLines,
      ecppack: ['[INFO] Connect Local Bridge (ws://127.0.0.1:8765) or Export ZIP and run make to pack bitstream.'],
      openFPGALoader: [`[INFO] Once design.bit is built, click Flash or run: openFPGALoader -c ft2232 --fpga-part LFE5U-25F-6BG256C --freq 100000 design.bit`],
    };

    updateActiveProject(
      (p) => ({
        ...p,
        buildReport: {
          ...p.buildReport,
          status: 'success',
          runner: 'preflight',
          lastRunAt: nowStr,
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
      `Pre-Flight PASS (${preflight.estimatedLuts} est. LUTs, ${activeProject.pins.length} pins). Connect Local Bridge for Yosys/nextpnr-ecp5.`
    );

    await recordBuildJob(activeProject.id, {
      action: 'preflight',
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

    setVerifying(false);
    setActiveView('timing-logs');
  };

  const handleFlash = async () => {
    const preflight = verifyProjectPreflight(activeProject, customIpBlocks);
    if (!preflight.passed) {
      setConsoleMsg('Cannot flash: schematic has Pre-Flight errors. Fix diagnostics first.');
      setActiveView('timing-logs');
      return;
    }

    const board = COLORLIGHT_BOARDS[activeProject.boardRevision];

    if (bridge.connected && wsRef.current?.readyState === WebSocket.OPEN) {
      bridgeLogsBufferRef.current.openFPGALoader = [];
      pendingBridgeContextRef.current = {
        projectId: activeProject.id,
        targetFreqMhz: preflight.targetFreqMhz,
        diagnostics: preflight.diagnostics,
      };
      setConsoleMsg(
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
      setActiveView('timing-logs');
      return;
    }

    if (bridge.hostToolchainAvailable) {
      try {
        await ensureProjectPersisted(activeProject);
        const res = await fetch('/api/toolchain/flash', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: activeProject.id,
            mode: flashOptions.mode,
            cable: flashOptions.cable,
            freqHz: flashOptions.freqHz ?? 100000,
            pins: flashOptions.pins?.trim() || undefined,
            cableIndex: flashOptions.cableIndex ?? undefined,
            icestudioCompat: Boolean(flashOptions.icestudioCompat),
          }),
        });
        const data = (await res.json()) as {
          success?: boolean;
          error?: string;
          logs?: string[];
          hints?: DiagnosticHint[];
        };
        if (res.ok) {
          updateActiveProject((p) => ({
            ...p,
            buildReport: {
              ...p.buildReport,
              hardwareHints: data.hints || [],
              logs: { ...p.buildReport.logs, openFPGALoader: data.logs || [] },
            },
          }), data.success ? 'Hardware flash complete.' : 'Hardware flash failed — inspect hints in Timing & Logs.');
          await refreshBuildJobs(activeProject.id);
          setActiveView('timing-logs');
          return;
        }
        if (data.error) {
          updateActiveProject((p) => ({
            ...p,
            buildReport: {
              ...p.buildReport,
              hardwareHints: data.hints || [
                { code: 'flash_precondition', severity: 'error', title: 'Flash Precondition Failed', detail: data.error! },
              ],
            },
          }), data.error);
          setActiveView('timing-logs');
          return;
        }
      } catch {
        // Fall back to Bridge Modal
      }
    }

    setConsoleMsg('Local Bridge not connected — opening Bridge setup to run openFPGALoader.');
    setBridgeModalOpen(true);
  };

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
      (p) => ({
        ...p,
        nodes: [
          ...p.nodes,
          {
            id: `node_${Date.now()}`,
            blockId: block.id,
            instanceName: `${block.id}_${count}`,
            x: 340 + (p.nodes.length % 4) * 60,
            y: 140 + (p.nodes.length % 3) * 60,
            parameterValues: paramDefaults,
          },
        ],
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
            <div className="h-[44px] bg-[#F4F6F7] border-b border-[#DCE0E4] px-4 flex items-center justify-between gap-3 shrink-0 overflow-x-auto">
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-[13px] font-medium text-slate-700 whitespace-nowrap truncate">
                  {breadcrumbText}
                </span>
                <span className="hidden xl:inline-block text-[11.5px] font-mono text-slate-700 bg-white border border-[#DCE0E4] rounded px-2 py-0.5 whitespace-nowrap">
                  {activeProject.filename} ({activeProject.boardRevision})
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="hidden lg:inline-block font-mono text-[11.5px] text-slate-600 bg-white border border-[#DCE0E4] rounded px-2.5 py-1 tabular-nums whitespace-nowrap">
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
                    ? 'Local Bridge: Connected'
                    : bridge.hostToolchainAvailable
                    ? 'Toolchain: Host Ready'
                    : 'Local Bridge: Pre-Flight'}
                </button>

                <button
                  onClick={handleVerifyYosys}
                  disabled={verifying}
                  className="inline-flex items-center gap-1.5 rounded bg-[#00979D] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#007F85] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  {verifying
                    ? 'Building...'
                    : bridge.connected || bridge.hostToolchainAvailable
                    ? 'Build (Yosys/P&R)'
                    : 'Verify (Pre-Flight)'}
                </button>

                <button
                  onClick={handleFlash}
                  className="inline-flex items-center gap-1.5 rounded border border-[#DCE0E4] bg-white px-2.5 py-1.5 text-[12px] font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5 text-slate-600" />
                  Flash
                </button>

                <button
                  onClick={() => downloadProjectZip(activeProject, customIpBlocks)}
                  title="Export Verilog + LPF + Makefile + .ice ZIP bundle"
                  className="inline-flex items-center gap-1 rounded border border-[#DCE0E4] bg-white px-2.5 py-1.5 text-[12px] font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Archive className="w-3.5 h-3.5 text-slate-600" />
                  Export ZIP
                </button>
              </div>
            </div>
          )}

          <main className="flex-1 min-h-0 overflow-hidden">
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
