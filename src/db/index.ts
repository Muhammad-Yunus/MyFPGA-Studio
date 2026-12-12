import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { drizzle, BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema';

export type Ecp5Db = BetterSQLite3Database<typeof schema>;

export interface DatabaseHandle {
  db: Ecp5Db;
  sqlite: Database.Database;
  close: () => void;
}

const DDL_SQL = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  filename TEXT NOT NULL,
  description TEXT NOT NULL,
  board_revision TEXT NOT NULL,
  hub75_buffer_bypassed INTEGER NOT NULL DEFAULT 0,
  accent_theme TEXT NOT NULL,
  icon_key TEXT NOT NULL,
  nodes_json TEXT NOT NULL,
  wires_json TEXT NOT NULL,
  pins_json TEXT NOT NULL,
  pll_config_json TEXT NOT NULL,
  build_report_json TEXT NOT NULL,
  imported_from_ice INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_ip_blocks (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL,
  category TEXT NOT NULL,
  color_theme TEXT NOT NULL,
  symbol_key TEXT NOT NULL,
  description TEXT NOT NULL,
  ports_json TEXT NOT NULL,
  parameters_json TEXT NOT NULL,
  resources_json TEXT NOT NULL,
  verilog_module TEXT NOT NULL,
  output_only_buffer INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS build_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  runner TEXT NOT NULL,
  status TEXT NOT NULL,
  target_freq_mhz REAL NOT NULL,
  achieved_freq_mhz REAL,
  luts_used INTEGER,
  ebr_used INTEGER,
  pll_used INTEGER,
  wns_ns REAL,
  tns_ns REAL,
  bitstream_bytes INTEGER,
  logs_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspace_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

export function createDatabase(dbPath?: string): DatabaseHandle {
  const targetPath = dbPath || process.env.DATABASE_PATH || './data/ecp5_studio.db';
  if (targetPath !== ':memory:') {
    const resolved = path.resolve(targetPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }

  const sqlite = new Database(targetPath === ':memory:' ? ':memory:' : path.resolve(targetPath));
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.exec(DDL_SQL);

  const db = drizzle(sqlite, { schema });
  return {
    db,
    sqlite,
    close: () => sqlite.close(),
  };
}
