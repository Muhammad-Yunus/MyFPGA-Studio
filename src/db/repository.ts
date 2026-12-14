import { desc, eq, sql } from 'drizzle-orm';
import { INITIAL_PROJECTS } from '../data/sampleProjects';
import {
  BlockCategory,
  BlockColorTheme,
  BoardRevision,
  BuildJobRecord,
  BuildReport,
  FpgaProject,
  IpBlockDefinition,
} from '../types/fpga';
import { DatabaseHandle } from './index';
import { buildJobs, customIpBlocks, projects, workspaceSettings } from './schema';

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function rowToProject(row: typeof projects.$inferSelect): FpgaProject {
  return {
    id: row.id,
    name: row.name,
    filename: row.filename,
    description: row.description,
    boardRevision: row.boardRevision as BoardRevision,
    hub75BufferBypassed: Boolean(row.hub75BufferBypassed),
    accentTheme: row.accentTheme as BlockColorTheme,
    iconKey: row.iconKey,
    nodes: safeJsonParse(row.nodesJson, []),
    wires: safeJsonParse(row.wiresJson, []),
    pins: safeJsonParse(row.pinsJson, []),
    pllConfig: safeJsonParse(row.pllConfigJson, {
      clkinFreqMhz: 25.0,
      clkinPin: 'P6',
      feedbackMode: 'CLKOP',
      outputs: [],
    }),
    buildReport: safeJsonParse(row.buildReportJson, {
      status: 'idle',
      targetFreqMhz: 50,
      achievedFreqMhz: 0,
      lutsUsed: 0,
      lutsTotal: 24288,
      ebrUsed: 0,
      ebrTotal: 56,
      pllUsed: 0,
      pllTotal: 2,
      wnsNs: 0,
      tnsNs: 0,
      bitstreamBytes: 0,
      criticalPaths: [],
      logs: { yosys: [], nextpnr: [], ecppack: [], openFPGALoader: [] },
    }),
    updatedAt: row.updatedAt,
    importedFromIce: Boolean(row.importedFromIce),
  };
}

function rowToCustomIp(row: typeof customIpBlocks.$inferSelect): IpBlockDefinition {
  return {
    id: row.id,
    name: row.name,
    title: row.title,
    subtitle: row.subtitle,
    category: row.category as BlockCategory,
    colorTheme: row.colorTheme as BlockColorTheme,
    symbolKey: row.symbolKey,
    description: row.description,
    ports: safeJsonParse(row.portsJson, []),
    parameters: safeJsonParse(row.parametersJson, []),
    resources: safeJsonParse(row.resourcesJson, { luts: 16, ebrs: 0, plls: 0, dsps: 0 }),
    verilogModule: row.verilogModule,
    outputOnlyBuffer: Boolean(row.outputOnlyBuffer),
    isCustom: true,
  };
}

function rowToBuildJob(row: typeof buildJobs.$inferSelect): BuildJobRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    action: row.action as BuildJobRecord['action'],
    runner: row.runner as BuildJobRecord['runner'],
    status: row.status as BuildJobRecord['status'],
    targetFreqMhz: row.targetFreqMhz,
    achievedFreqMhz: row.achievedFreqMhz,
    lutsUsed: row.lutsUsed,
    ebrUsed: row.ebrUsed,
    pllUsed: row.pllUsed,
    wnsNs: row.wnsNs,
    tnsNs: row.tnsNs,
    bitstreamBytes: row.bitstreamBytes,
    logs: safeJsonParse<BuildReport['logs']>(row.logsJson, {
      yosys: [],
      nextpnr: [],
      ecppack: [],
      openFPGALoader: [],
    }),
    createdAt: row.createdAt,
  };
}

export function createRepository(handle: DatabaseHandle) {
  const { db } = handle;

  function ensureSeeded(): void {
    const countRow = db
      .select({ count: sql<number>`count(*)` })
      .from(projects)
      .get();
    if ((countRow?.count ?? 0) === 0) {
      const now = Date.now();
      INITIAL_PROJECTS.forEach((proj, idx) => {
        db.insert(projects)
          .values({
            id: proj.id,
            name: proj.name,
            filename: proj.filename,
            description: proj.description,
            boardRevision: proj.boardRevision,
            hub75BufferBypassed: proj.hub75BufferBypassed,
            accentTheme: proj.accentTheme,
            iconKey: proj.iconKey,
            nodesJson: JSON.stringify(proj.nodes),
            wiresJson: JSON.stringify(proj.wires),
            pinsJson: JSON.stringify(proj.pins),
            pllConfigJson: JSON.stringify(proj.pllConfig),
            buildReportJson: JSON.stringify(proj.buildReport),
            importedFromIce: Boolean(proj.importedFromIce),
            updatedAt: proj.updatedAt,
            createdAt: now - idx * 1000,
          })
          .onConflictDoNothing()
          .run();
      });

      const existingActive = db
        .select()
        .from(workspaceSettings)
        .where(eq(workspaceSettings.key, 'active_project_id'))
        .get();
      if (!existingActive && INITIAL_PROJECTS[0]) {
        db.insert(workspaceSettings)
          .values({
            key: 'active_project_id',
            value: INITIAL_PROJECTS[0].id,
            updatedAt: new Date().toISOString(),
          })
          .onConflictDoNothing()
          .run();
      }
    }
  }

  function listProjects(): FpgaProject[] {
    ensureSeeded();
    const rows = db.select().from(projects).orderBy(desc(projects.createdAt)).all();
    return rows.map(rowToProject);
  }

  function getProjectById(id: string): FpgaProject | null {
    ensureSeeded();
    const row = db.select().from(projects).where(eq(projects.id, id)).get();
    return row ? rowToProject(row) : null;
  }

  function upsertProject(proj: FpgaProject): FpgaProject {
    const existing = db.select({ createdAt: projects.createdAt }).from(projects).where(eq(projects.id, proj.id)).get();
    const now = Date.now();
    const updatedAt = proj.updatedAt || new Date().toISOString().slice(0, 10);

    db.insert(projects)
      .values({
        id: proj.id,
        name: proj.name,
        filename: proj.filename,
        description: proj.description,
        boardRevision: proj.boardRevision,
        hub75BufferBypassed: Boolean(proj.hub75BufferBypassed),
        accentTheme: proj.accentTheme,
        iconKey: proj.iconKey,
        nodesJson: JSON.stringify(proj.nodes || []),
        wiresJson: JSON.stringify(proj.wires || []),
        pinsJson: JSON.stringify(proj.pins || []),
        pllConfigJson: JSON.stringify(proj.pllConfig),
        buildReportJson: JSON.stringify(proj.buildReport),
        importedFromIce: Boolean(proj.importedFromIce),
        updatedAt,
        createdAt: existing?.createdAt ?? now,
      })
      .onConflictDoUpdate({
        target: projects.id,
        set: {
          name: proj.name,
          filename: proj.filename,
          description: proj.description,
          boardRevision: proj.boardRevision,
          hub75BufferBypassed: Boolean(proj.hub75BufferBypassed),
          accentTheme: proj.accentTheme,
          iconKey: proj.iconKey,
          nodesJson: JSON.stringify(proj.nodes || []),
          wiresJson: JSON.stringify(proj.wires || []),
          pinsJson: JSON.stringify(proj.pins || []),
          pllConfigJson: JSON.stringify(proj.pllConfig),
          buildReportJson: JSON.stringify(proj.buildReport),
          importedFromIce: Boolean(proj.importedFromIce),
          updatedAt,
        },
      })
      .run();

    return { ...proj, updatedAt };
  }

  function deleteProject(id: string): boolean {
    const res = db.delete(projects).where(eq(projects.id, id)).run();
    return res.changes > 0;
  }

  function listCustomIpBlocks(): IpBlockDefinition[] {
    const rows = db.select().from(customIpBlocks).orderBy(desc(customIpBlocks.updatedAt)).all();
    return rows.map(rowToCustomIp);
  }

  function upsertCustomIpBlock(block: IpBlockDefinition): IpBlockDefinition {
    const now = Date.now();
    const existing = db
      .select({ createdAt: customIpBlocks.createdAt })
      .from(customIpBlocks)
      .where(eq(customIpBlocks.id, block.id))
      .get();

    db.insert(customIpBlocks)
      .values({
        id: block.id,
        name: block.name,
        title: block.title,
        subtitle: block.subtitle,
        category: block.category,
        colorTheme: block.colorTheme,
        symbolKey: block.symbolKey,
        description: block.description,
        portsJson: JSON.stringify(block.ports || []),
        parametersJson: JSON.stringify(block.parameters || []),
        resourcesJson: JSON.stringify(block.resources || { luts: 16, ebrs: 0, plls: 0, dsps: 0 }),
        verilogModule: block.verilogModule,
        outputOnlyBuffer: Boolean(block.outputOnlyBuffer),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: customIpBlocks.id,
        set: {
          name: block.name,
          title: block.title,
          subtitle: block.subtitle,
          category: block.category,
          colorTheme: block.colorTheme,
          symbolKey: block.symbolKey,
          description: block.description,
          portsJson: JSON.stringify(block.ports || []),
          parametersJson: JSON.stringify(block.parameters || []),
          resourcesJson: JSON.stringify(block.resources || { luts: 16, ebrs: 0, plls: 0, dsps: 0 }),
          verilogModule: block.verilogModule,
          outputOnlyBuffer: Boolean(block.outputOnlyBuffer),
          updatedAt: now,
        },
      })
      .run();

    return { ...block, isCustom: true };
  }

  function deleteCustomIpBlock(id: string): boolean {
    const res = db.delete(customIpBlocks).where(eq(customIpBlocks.id, id)).run();
    return res.changes > 0;
  }

  function listBuildJobs(projectId: string, limit = 20): BuildJobRecord[] {
    const rows = db
      .select()
      .from(buildJobs)
      .where(eq(buildJobs.projectId, projectId))
      .orderBy(desc(buildJobs.createdAt))
      .limit(limit)
      .all();
    return rows.map(rowToBuildJob);
  }

  function insertBuildJob(job: BuildJobRecord): BuildJobRecord {
    const projectExists = db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, job.projectId))
      .get();
    if (!projectExists) {
      throw new Error(`Project '${job.projectId}' does not exist in workspace database.`);
    }

    db.insert(buildJobs)
      .values({
        id: job.id,
        projectId: job.projectId,
        action: job.action,
        runner: job.runner,
        status: job.status,
        targetFreqMhz: job.targetFreqMhz,
        achievedFreqMhz: job.achievedFreqMhz,
        lutsUsed: job.lutsUsed,
        ebrUsed: job.ebrUsed,
        pllUsed: job.pllUsed,
        wnsNs: job.wnsNs,
        tnsNs: job.tnsNs,
        bitstreamBytes: job.bitstreamBytes,
        logsJson: JSON.stringify(job.logs),
        createdAt: job.createdAt,
      })
      .run();
    return job;
  }

  function getWorkspaceSetting(key: string): string | null {
    ensureSeeded();
    const row = db
      .select()
      .from(workspaceSettings)
      .where(eq(workspaceSettings.key, key))
      .get();
    return row?.value ?? null;
  }

  function setWorkspaceSetting(key: string, value: string): void {
    const now = new Date().toISOString();
    db.insert(workspaceSettings)
      .values({ key, value, updatedAt: now })
      .onConflictDoUpdate({
        target: workspaceSettings.key,
        set: { value, updatedAt: now },
      })
      .run();
  }

  return {
    ensureSeeded,
    listProjects,
    getProjectById,
    upsertProject,
    deleteProject,
    listCustomIpBlocks,
    upsertCustomIpBlock,
    deleteCustomIpBlock,
    listBuildJobs,
    insertBuildJob,
    getWorkspaceSetting,
    setWorkspaceSetting,
  };
}

export type Ecp5Repository = ReturnType<typeof createRepository>;
