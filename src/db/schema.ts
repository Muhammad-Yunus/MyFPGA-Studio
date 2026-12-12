import { integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  filename: text('filename').notNull(),
  description: text('description').notNull(),
  boardRevision: text('board_revision').notNull(),
  hub75BufferBypassed: integer('hub75_buffer_bypassed', { mode: 'boolean' }).notNull().default(false),
  accentTheme: text('accent_theme').notNull(),
  iconKey: text('icon_key').notNull(),
  nodesJson: text('nodes_json').notNull(),
  wiresJson: text('wires_json').notNull(),
  pinsJson: text('pins_json').notNull(),
  pllConfigJson: text('pll_config_json').notNull(),
  buildReportJson: text('build_report_json').notNull(),
  importedFromIce: integer('imported_from_ice', { mode: 'boolean' }).notNull().default(false),
  updatedAt: text('updated_at').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const customIpBlocks = sqliteTable('custom_ip_blocks', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull(),
  category: text('category').notNull(),
  colorTheme: text('color_theme').notNull(),
  symbolKey: text('symbol_key').notNull(),
  description: text('description').notNull(),
  portsJson: text('ports_json').notNull(),
  parametersJson: text('parameters_json').notNull(),
  resourcesJson: text('resources_json').notNull(),
  verilogModule: text('verilog_module').notNull(),
  outputOnlyBuffer: integer('output_only_buffer', { mode: 'boolean' }).notNull().default(false),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const buildJobs = sqliteTable('build_jobs', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  action: text('action').notNull(),
  runner: text('runner').notNull(),
  status: text('status').notNull(),
  targetFreqMhz: real('target_freq_mhz').notNull(),
  achievedFreqMhz: real('achieved_freq_mhz'),
  lutsUsed: integer('luts_used'),
  ebrUsed: integer('ebr_used'),
  pllUsed: integer('pll_used'),
  wnsNs: real('wns_ns'),
  tnsNs: real('tns_ns'),
  bitstreamBytes: integer('bitstream_bytes'),
  logsJson: text('logs_json').notNull(),
  createdAt: text('created_at').notNull(),
});

export const workspaceSettings = sqliteTable('workspace_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull(),
});
