import 'dotenv/config';
import { execFile, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import { promisify } from 'util';
import express, { Express, Request, Response } from 'express';
import { createDatabase } from './src/db/index';
import { createRepository, Ecp5Repository } from './src/db/repository';
import { BuildJobRecord, FpgaProject, IpBlockDefinition } from './src/types/fpga';
import { parseToolchainLogs, parseVerilogModule, sanitizeVerilogIdentifier } from './src/utils/verilogParser';

const execFileAsync = promisify(execFile);
const HOST_WORKSPACE_ROOT = path.resolve(os.tmpdir(), 'ecp5-studio-host-workspaces');

function sanitizeSlug(raw: string, fallback = 'project'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return cleaned || fallback;
}

function resolveConfinedPath(baseDir: string, relPath: string): string | null {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('\0')) return null;
  const resolvedBase = path.resolve(baseDir);
  const target = path.resolve(resolvedBase, normalized);
  if (target === resolvedBase || !target.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return target;
}

async function probeBinaryVersion(bin: string, args: string[]): Promise<string | null> {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, { timeout: 2500 });
    const firstLine = (stdout || stderr || '').split(/\r?\n/).find((l) => l.trim().length > 0);
    return firstLine?.trim() || bin;
  } catch {
    return null;
  }
}

async function runHostCommand(
  cmd: string,
  args: string[],
  cwd: string
): Promise<{ code: number; lines: string[] }> {
  return new Promise((resolve) => {
    const lines: string[] = [];
    const proc = spawn(cmd, args, { cwd, shell: false });
    const pushLines = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      for (const l of text.split(/\r?\n/)) {
        if (l.trim().length > 0) lines.push(l);
      }
    };
    proc.stdout.on('data', pushLines);
    proc.stderr.on('data', pushLines);
    proc.on('error', (err) => {
      lines.push(`[ERROR] Failed to spawn ${cmd}: ${err.message}`);
      resolve({ code: 1, lines });
    });
    proc.on('close', (code) => {
      resolve({ code: code ?? 1, lines });
    });
  });
}

export function createApp(repo: Ecp5Repository): Express {
  const app = express();
  app.use(express.json({ limit: '50mb' }));
  app.use((err: { type?: string; status?: number; message?: string }, _req: Request, res: Response, next: express.NextFunction) => {
    if (err?.type === 'entity.too.large' || err?.status === 413) {
      res.status(413).json({
        error: 'Request payload exceeded 50MB limit. Large Icestudio dependencies are deduplicated automatically; retry saving or reduce embedded assets.',
      });
      return;
    }
    next(err);
  });

  repo.ensureSeeded();

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, db: 'sqlite+drizzle' });
  });

  // ---------------------------------------------------------------------------
  // Projects CRUD
  // ---------------------------------------------------------------------------
  app.get('/api/projects', (_req: Request, res: Response) => {
    try {
      const projects = repo.listProjects();
      const activeProjectId = repo.getWorkspaceSetting('active_project_id') || projects[0]?.id || null;
      res.json({ projects, activeProjectId });
    } catch {
      res.status(500).json({ error: 'Failed to load FPGA projects from SQLite.' });
    }
  });

  app.post('/api/projects', (req: Request, res: Response) => {
    try {
      const proj = req.body as Partial<FpgaProject>;
      if (!proj || typeof proj.id !== 'string' || typeof proj.name !== 'string') {
        res.status(400).json({ error: 'Missing required project id or name.' });
        return;
      }
      if (!Array.isArray(proj.nodes) || !Array.isArray(proj.wires) || !Array.isArray(proj.pins)) {
        res.status(400).json({ error: 'Project must contain nodes, wires, and pins arrays.' });
        return;
      }
      const saved = repo.upsertProject(proj as FpgaProject);
      repo.setWorkspaceSetting('active_project_id', saved.id);
      res.status(201).json({ project: saved });
    } catch {
      res.status(500).json({ error: 'Failed to save project to SQLite.' });
    }
  });

  app.put('/api/projects/:id', (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const body = req.body as Partial<FpgaProject>;
      if (!body || typeof body.name !== 'string' || !Array.isArray(body.nodes)) {
        res.status(400).json({ error: 'Invalid project payload.' });
        return;
      }
      const saved = repo.upsertProject({ ...(body as FpgaProject), id });
      res.json({ project: saved });
    } catch {
      res.status(500).json({ error: 'Failed to update project in SQLite.' });
    }
  });

  app.delete('/api/projects/:id', (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const all = repo.listProjects();
      if (all.length <= 1) {
        res.status(400).json({ error: 'Cannot delete the last remaining workspace project.' });
        return;
      }
      const deleted = repo.deleteProject(id);
      if (!deleted) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const activeId = repo.getWorkspaceSetting('active_project_id');
      let nextActiveId = activeId;
      if (activeId === id) {
        const remaining = repo.listProjects();
        nextActiveId = remaining[0]?.id || null;
        if (nextActiveId) repo.setWorkspaceSetting('active_project_id', nextActiveId);
      }
      res.json({ deleted: true, activeProjectId: nextActiveId });
    } catch {
      res.status(500).json({ error: 'Failed to delete project from SQLite.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Workspace Settings (Active Project)
  // ---------------------------------------------------------------------------
  app.get('/api/settings/active-project', (_req: Request, res: Response) => {
    const activeProjectId = repo.getWorkspaceSetting('active_project_id');
    res.json({ activeProjectId });
  });

  app.put('/api/settings/active-project', (req: Request, res: Response) => {
    const { activeProjectId } = (req.body || {}) as { activeProjectId?: string };
    if (!activeProjectId || typeof activeProjectId !== 'string') {
      res.status(400).json({ error: 'activeProjectId is required.' });
      return;
    }
    repo.setWorkspaceSetting('active_project_id', activeProjectId);
    res.json({ activeProjectId });
  });

  // ---------------------------------------------------------------------------
  // Custom IP Blocks CRUD
  // ---------------------------------------------------------------------------
  app.get('/api/ip-blocks', (_req: Request, res: Response) => {
    try {
      const ipBlocks = repo.listCustomIpBlocks();
      res.json({ ipBlocks });
    } catch {
      res.status(500).json({ error: 'Failed to load custom IP blocks from SQLite.' });
    }
  });

  app.post('/api/ip-blocks', (req: Request, res: Response) => {
    try {
      const body = req.body as Partial<IpBlockDefinition>;
      if (!body || typeof body.verilogModule !== 'string' || !body.verilogModule.trim()) {
        res.status(400).json({ error: 'verilogModule source code is required.' });
        return;
      }
      const parsed = parseVerilogModule(body.verilogModule);
      if (parsed.errors.length > 0 || !parsed.moduleName) {
        res.status(400).json({
          error: parsed.errors[0] || 'Invalid Verilog-2001 module declaration.',
          diagnostics: parsed.errors,
        });
        return;
      }

      const id = sanitizeVerilogIdentifier(body.id || parsed.moduleName, 'custom_ip');
      const block: IpBlockDefinition = {
        id,
        name: body.name?.trim() || parsed.moduleName,
        title: body.title?.trim() || parsed.moduleName,
        subtitle: body.subtitle?.trim() || `Custom Verilog-2001 IP (${parsed.ports.length} ports)`,
        category: body.category || 'display-io',
        colorTheme: body.colorTheme || 'teal',
        symbolKey: body.symbolKey || 'chip_logic',
        description: body.description?.trim() || `User-created Verilog-2001 module '${parsed.moduleName}'`,
        ports: Array.isArray(body.ports) && body.ports.length > 0 ? body.ports : parsed.ports,
        parameters: Array.isArray(body.parameters) ? body.parameters : parsed.parameters,
        resources: body.resources || { luts: 24, ebrs: 0, plls: 0, dsps: 0 },
        verilogModule: body.verilogModule,
        outputOnlyBuffer: Boolean(body.outputOnlyBuffer),
        isCustom: true,
      };

      const saved = repo.upsertCustomIpBlock(block);
      res.status(201).json({ ipBlock: saved });
    } catch {
      res.status(500).json({ error: 'Failed to store custom IP block in SQLite.' });
    }
  });

  app.put('/api/ip-blocks/:id', (req: Request, res: Response) => {
    try {
      const id = sanitizeVerilogIdentifier(String(req.params.id), 'custom_ip');
      const body = req.body as Partial<IpBlockDefinition>;
      if (!body || typeof body.verilogModule !== 'string' || !body.verilogModule.trim()) {
        res.status(400).json({ error: 'verilogModule source code is required.' });
        return;
      }
      const parsed = parseVerilogModule(body.verilogModule);
      if (parsed.errors.length > 0 || !parsed.moduleName) {
        res.status(400).json({
          error: parsed.errors[0] || 'Invalid Verilog-2001 module declaration.',
          diagnostics: parsed.errors,
        });
        return;
      }

      const block: IpBlockDefinition = {
        id,
        name: body.name?.trim() || parsed.moduleName,
        title: body.title?.trim() || parsed.moduleName,
        subtitle: body.subtitle?.trim() || `Custom Verilog-2001 IP (${parsed.ports.length} ports)`,
        category: body.category || 'display-io',
        colorTheme: body.colorTheme || 'teal',
        symbolKey: body.symbolKey || 'chip_logic',
        description: body.description?.trim() || `User-created Verilog-2001 module '${parsed.moduleName}'`,
        ports: Array.isArray(body.ports) && body.ports.length > 0 ? body.ports : parsed.ports,
        parameters: Array.isArray(body.parameters) ? body.parameters : parsed.parameters,
        resources: body.resources || { luts: 24, ebrs: 0, plls: 0, dsps: 0 },
        verilogModule: body.verilogModule,
        outputOnlyBuffer: Boolean(body.outputOnlyBuffer),
        isCustom: true,
      };

      const saved = repo.upsertCustomIpBlock(block);
      res.json({ ipBlock: saved });
    } catch {
      res.status(500).json({ error: 'Failed to update custom IP block in SQLite.' });
    }
  });

  app.delete('/api/ip-blocks/:id', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const deleted = repo.deleteCustomIpBlock(id);
    if (!deleted) {
      res.status(404).json({ error: 'Custom IP block not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  // ---------------------------------------------------------------------------
  // Build Jobs History
  // ---------------------------------------------------------------------------
  app.get('/api/projects/:id/builds', (req: Request, res: Response) => {
    const projectId = String(req.params.id);
    const builds = repo.listBuildJobs(projectId, 25);
    res.json({ builds });
  });

  app.post('/api/projects/:id/builds', (req: Request, res: Response) => {
    try {
      const projectId = String(req.params.id);
      const proj = repo.getProjectById(projectId);
      if (!proj) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const body = (req.body || {}) as Partial<BuildJobRecord>;
      const job: BuildJobRecord = {
        id: body.id || `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        projectId,
        action: body.action || 'preflight',
        runner: body.runner || 'preflight',
        status: body.status || 'success',
        targetFreqMhz: Number(body.targetFreqMhz ?? proj.buildReport.targetFreqMhz ?? 50),
        achievedFreqMhz: body.achievedFreqMhz ?? null,
        lutsUsed: body.lutsUsed ?? null,
        ebrUsed: body.ebrUsed ?? null,
        pllUsed: body.pllUsed ?? null,
        wnsNs: body.wnsNs ?? null,
        tnsNs: body.tnsNs ?? null,
        bitstreamBytes: body.bitstreamBytes ?? null,
        logs: body.logs || { yosys: [], nextpnr: [], ecppack: [], openFPGALoader: [] },
        createdAt: body.createdAt || new Date().toISOString(),
      };
      const saved = repo.insertBuildJob(job);
      res.status(201).json({ build: saved });
    } catch {
      res.status(500).json({ error: 'Failed to record build job in SQLite.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Host Toolchain Probe & Execution (if FPGA binaries are installed on host)
  // ---------------------------------------------------------------------------
  app.get('/api/toolchain/status', async (_req: Request, res: Response) => {
    const [yosys, nextpnr, ecppack, openFPGALoader] = await Promise.all([
      probeBinaryVersion('yosys', ['-V']),
      probeBinaryVersion('nextpnr-ecp5', ['--version']),
      probeBinaryVersion('ecppack', ['--help']),
      probeBinaryVersion('openFPGALoader', ['--version']),
    ]);
    const available = Boolean(yosys && nextpnr && ecppack);
    res.json({
      available,
      versions: {
        ...(yosys ? { yosys } : {}),
        ...(nextpnr ? { nextpnr } : {}),
        ...(ecppack ? { ecppack: 'ecppack' } : {}),
        ...(openFPGALoader ? { openFPGALoader } : {}),
      },
    });
  });

  app.post('/api/toolchain/verify', async (req: Request, res: Response) => {
    const [yosys, nextpnr, ecppack] = await Promise.all([
      probeBinaryVersion('yosys', ['-V']),
      probeBinaryVersion('nextpnr-ecp5', ['--version']),
      probeBinaryVersion('ecppack', ['--help']),
    ]);
    if (!yosys || !nextpnr || !ecppack) {
      res.status(503).json({
        error:
          'Host binaries (yosys, nextpnr-ecp5, ecppack) are not installed on this server. Connect the Local Bridge (ws://127.0.0.1:8765) on your workstation.',
      });
      return;
    }

    const { projectId, freq, pkg, speedGrade, files } = (req.body || {}) as {
      projectId?: string;
      freq?: number;
      pkg?: string;
      speedGrade?: string;
      files?: Record<string, string>;
    };

    if (!projectId || !files || typeof files['top.v'] !== 'string') {
      res.status(400).json({ error: 'projectId and files bundle (including top.v) are required.' });
      return;
    }

    const safeProjId = sanitizeSlug(projectId, 'proj');
    const workDir = path.join(HOST_WORKSPACE_ROOT, safeProjId);
    fs.mkdirSync(workDir, { recursive: true });
    const ipDir = path.join(workDir, 'ip');
    if (fs.existsSync(ipDir)) fs.rmSync(ipDir, { recursive: true, force: true });

    for (const [rel, content] of Object.entries(files)) {
      if (typeof content !== 'string') continue;
      const target = resolveConfinedPath(workDir, rel);
      if (!target) {
        res.status(400).json({ error: `Invalid file path '${rel}'.` });
        return;
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content, 'utf8');
    }

    const ipFiles = fs.existsSync(ipDir)
      ? fs
          .readdirSync(ipDir)
          .filter((f) => f.endsWith('.v'))
          .map((f) => `ip/${f}`)
      : [];
    const targetFreq = Number(freq) || 50;
    const safePkg = sanitizeSlug(pkg || 'CABGA256', 'CABGA256');
    const safeSpeed = String(speedGrade || '6').replace(/[^0-9]/g, '') || '6';

    const yosysRes = await runHostCommand(
      'yosys',
      ['-p', `read_verilog top.v ${ipFiles.join(' ')}; synth_ecp5 -top top -json design.json`],
      workDir
    );
    let nextpnrLines: string[] = [];
    let ecppackLines: string[] = [];
    let bitstreamBytes = 0;
    let success = yosysRes.code === 0;

    if (success) {
      const nextRes = await runHostCommand(
        'nextpnr-ecp5',
        [
          '--25k',
          '--package',
          safePkg,
          '--speed',
          safeSpeed,
          '--json',
          'design.json',
          '--lpf',
          'colorlight_5a75e.lpf',
          '--textcfg',
          'design.config',
          '--freq',
          String(targetFreq),
        ],
        workDir
      );
      nextpnrLines = nextRes.lines;
      success = nextRes.code === 0;
    }

    if (success) {
      const packRes = await runHostCommand(
        'ecppack',
        ['--compress', '--freq', '62.0', 'design.config', 'design.bit'],
        workDir
      );
      ecppackLines = packRes.lines;
      success = packRes.code === 0;
      const bitFile = path.join(workDir, 'design.bit');
      if (success && fs.existsSync(bitFile)) {
        bitstreamBytes = fs.statSync(bitFile).size;
      }
    }

    const parsed = parseToolchainLogs(yosysRes.lines, nextpnrLines, bitstreamBytes, targetFreq);
    const logs = {
      yosys: yosysRes.lines,
      nextpnr: nextpnrLines,
      ecppack: ecppackLines,
      openFPGALoader: [],
    };

    const job: BuildJobRecord = {
      id: `job_${Date.now()}`,
      projectId,
      action: 'verify',
      runner: 'host-toolchain',
      status: success ? 'success' : 'error',
      targetFreqMhz: targetFreq,
      achievedFreqMhz: parsed.achievedFreqMhz || null,
      lutsUsed: parsed.lutsUsed,
      ebrUsed: parsed.ebrUsed,
      pllUsed: parsed.pllUsed,
      wnsNs: parsed.wnsNs,
      tnsNs: parsed.tnsNs,
      bitstreamBytes,
      logs,
      createdAt: new Date().toISOString(),
    };
    repo.insertBuildJob(job);

    res.json({ success, metrics: parsed, logs, job });
  });

  app.post('/api/toolchain/flash', async (req: Request, res: Response) => {
    const loader = await probeBinaryVersion('openFPGALoader', ['--version']);
    if (!loader) {
      res.status(503).json({
        error:
          'openFPGALoader is not installed on this server. Connect Local Bridge (ws://127.0.0.1:8765) to flash hardware.',
      });
      return;
    }

    const { projectId, mode, cable } = (req.body || {}) as {
      projectId?: string;
      mode?: 'sram' | 'flash';
      cable?: string;
    };
    if (!projectId) {
      res.status(400).json({ error: 'projectId is required.' });
      return;
    }

    const safeProjId = sanitizeSlug(projectId, 'proj');
    const workDir = path.join(HOST_WORKSPACE_ROOT, safeProjId);
    const bitFile = path.join(workDir, 'design.bit');
    if (!fs.existsSync(bitFile)) {
      res.status(400).json({ error: 'No design.bit bitstream found. Run Verify (Yosys) first.' });
      return;
    }

    const args = ['-b', 'colorlight-5a-75e'];
    if (cable && cable !== 'auto') args.push('-c', sanitizeSlug(cable, 'ft232'));
    if (mode === 'flash') args.push('-f');
    args.push('design.bit');

    const flashRes = await runHostCommand('openFPGALoader', args, workDir);
    const success = flashRes.code === 0;
    const job: BuildJobRecord = {
      id: `job_${Date.now()}`,
      projectId,
      action: 'flash',
      runner: 'host-toolchain',
      status: success ? 'success' : 'error',
      targetFreqMhz: 50,
      achievedFreqMhz: null,
      lutsUsed: null,
      ebrUsed: null,
      pllUsed: null,
      wnsNs: null,
      tnsNs: null,
      bitstreamBytes: fs.statSync(bitFile).size,
      logs: { yosys: [], nextpnr: [], ecppack: [], openFPGALoader: flashRes.lines },
      createdAt: new Date().toISOString(),
    };
    repo.insertBuildJob(job);

    res.json({ success, logs: flashRes.lines, job });
  });

  return app;
}

async function startServer() {
  const handle = createDatabase();
  const repo = createRepository(handle);
  const app = createApp(repo);
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[MY FPGA STUDIO] Server listening on http://0.0.0.0:${PORT}`);
  });
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  startServer().catch((err) => {
    console.error('[MY FPGA STUDIO] Fatal server startup error:', err);
    process.exit(1);
  });
}
