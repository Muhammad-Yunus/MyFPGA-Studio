export type VerilogCompletionKind =
  | 'port'
  | 'wire'
  | 'reg'
  | 'param'
  | 'func'
  | 'inst'
  | 'keyword'
  | 'directive'
  | 'system'
  | 'primitive'
  | 'snippet'
  | 'pin';

export interface VerilogCompletionItem {
  label: string;
  insertText: string;
  kind: VerilogCompletionKind;
  detail: string;
  /** Optional caret offset from the start of insertText (defaults to insertText.length). */
  caretOffset?: number;
}

export interface CompletionQueryResult {
  items: VerilogCompletionItem[];
  replaceStart: number;
  replaceEnd: number;
  prefix: string;
}

const KEYWORD_ITEMS: Array<{ label: string; detail: string; insertText?: string }> = [
  { label: 'module', detail: 'Declare Verilog module' },
  { label: 'endmodule', detail: 'End module declaration' },
  { label: 'input', detail: 'Input port direction' },
  { label: 'output', detail: 'Output port direction' },
  { label: 'inout', detail: 'Bidirectional port direction' },
  { label: 'wire', detail: 'Net (continuous-assign) type' },
  { label: 'reg', detail: 'Procedural variable type' },
  { label: 'integer', detail: '32-bit signed loop/index variable' },
  { label: 'genvar', detail: 'Generate loop index variable' },
  { label: 'parameter', detail: 'Overridable constant parameter' },
  { label: 'localparam', detail: 'Internal non-overridable constant' },
  { label: 'assign', detail: 'Continuous net assignment' },
  { label: 'always', detail: 'Procedural block' },
  { label: 'posedge', detail: 'Rising edge sensitivity' },
  { label: 'negedge', detail: 'Falling edge sensitivity' },
  { label: 'begin', detail: 'Start sequential block' },
  { label: 'end', detail: 'End sequential block' },
  { label: 'if', detail: 'Conditional branch' },
  { label: 'else', detail: 'Alternate branch' },
  { label: 'case', detail: 'Case selection statement' },
  { label: 'casex', detail: 'Case treating x/z as don\'t-care' },
  { label: 'casez', detail: 'Case treating z/? as don\'t-care' },
  { label: 'endcase', detail: 'End case statement' },
  { label: 'default', detail: 'Default case branch' },
  { label: 'for', detail: 'For loop statement' },
  { label: 'while', detail: 'While loop statement' },
  { label: 'repeat', detail: 'Fixed-count repeat loop' },
  { label: 'generate', detail: 'Start generate block' },
  { label: 'endgenerate', detail: 'End generate block' },
  { label: 'function', detail: 'Declare combinational function' },
  { label: 'endfunction', detail: 'End function declaration' },
  { label: 'task', detail: 'Declare procedural task' },
  { label: 'endtask', detail: 'End task declaration' },
  { label: 'initial', detail: 'Initial power-on/sim block' },
  { label: 'signed', detail: 'Signed arithmetic modifier' },
  { label: 'unsigned', detail: 'Unsigned arithmetic modifier' },
  { label: 'defparam', detail: 'Parameter override keyword' },
  { label: 'or', detail: 'Sensitivity list separator' },
];

const DIRECTIVE_ITEMS: Array<{ label: string; detail: string }> = [
  { label: '`ifdef', detail: 'Conditional compile if macro defined' },
  { label: '`ifndef', detail: 'Conditional compile if macro undefined' },
  { label: '`elsif', detail: 'Alternate conditional compile branch' },
  { label: '`else', detail: 'Fallback conditional compile branch' },
  { label: '`endif', detail: 'Close conditional compile directive' },
  { label: '`define', detail: 'Define preprocessor macro' },
  { label: '`undef', detail: 'Undefine preprocessor macro' },
  { label: '`timescale', detail: 'Simulation time unit / precision' },
  { label: '`default_nettype', detail: 'Set implicit net type (e.g. none)' },
  { label: '`include', detail: 'Include Verilog header file' },
];

const SYSTEM_ITEMS: Array<{ label: string; insertText: string; detail: string; caretOffset?: number }> = [
  { label: '$clog2', insertText: '$clog2()', detail: 'Ceiling log2 (constant expr)', caretOffset: 7 },
  { label: '$signed', insertText: '$signed()', detail: 'Cast expression to signed', caretOffset: 8 },
  { label: '$unsigned', insertText: '$unsigned()', detail: 'Cast expression to unsigned', caretOffset: 10 },
  { label: '$readmemh', insertText: '$readmemh("", );', detail: 'Init memory from hex file', caretOffset: 11 },
  { label: '$readmemb', insertText: '$readmemb("", );', detail: 'Init memory from binary file', caretOffset: 11 },
  { label: '$display', insertText: '$display("");', detail: 'Simulation console print', caretOffset: 10 },
  { label: '$finish', insertText: '$finish;', detail: 'Terminate simulation' },
  { label: '$stop', insertText: '$stop;', detail: 'Pause simulation' },
];

const ECP5_PRIMITIVES_INFO: Record<string, { detail: string; ports: string[] }> = {
  EHXPLLL: {
    detail: 'ECP5 hard PLL primitive',
    ports: [
      'CLKI', 'CLKFB', 'RST', 'STDBY', 'PHASESEL0', 'PHASESEL1', 'PHASEDIR',
      'PHASESTEP', 'PHASELOADREG', 'PLLWAKESYNC', 'ENCLKOP', 'ENCLKOS', 'ENCLKOS2',
      'ENCLKOS3', 'CLKOP', 'CLKOS', 'CLKOS2', 'CLKOS3', 'LOCK', 'INTLOCK', 'CLKINTFB',
      'CLKI_DIV', 'CLKFB_DIV', 'CLKOP_DIV', 'CLKOS_DIV', 'CLKOS2_DIV', 'CLKOS3_DIV',
      'CLKOP_ENABLE', 'CLKOS_ENABLE', 'CLKOS2_ENABLE', 'CLKOS3_ENABLE',
      'CLKOP_CPHASE', 'CLKOP_FPHASE', 'FEEDBK_PATH', 'PLLRST_ENA', 'INTFB_WAKE',
      'STDBY_ENABLE', 'DPHASE_SOURCE', 'OUTDIVIDER_MUXA', 'OUTDIVIDER_MUXB',
      'OUTDIVIDER_MUXC', 'OUTDIVIDER_MUXD',
    ],
  },
  DP16KD: {
    detail: 'ECP5 18Kb true dual-port Block RAM',
    ports: [
      'CLKA', 'CEA', 'OCEA', 'WEA', 'CSA0', 'CSA1', 'CSA2', 'RSTA',
      'CLKB', 'CEB', 'OCEB', 'WEB', 'CSB0', 'CSB1', 'CSB2', 'RSTB',
      'ADA0', 'ADA1', 'ADA2', 'ADA3', 'ADA4', 'ADA5', 'ADA6', 'ADA7',
      'ADA8', 'ADA9', 'ADA10', 'ADA11', 'ADA12', 'ADA13',
      'DIA0', 'DOA0', 'DIB0', 'DOB0',
      'DATA_WIDTH_A', 'DATA_WIDTH_B', 'REGMODE_A', 'REGMODE_B', 'RESETMODE', 'CSDECODE_A', 'CSDECODE_B',
    ],
  },
  PDPW16KD: {
    detail: 'ECP5 18Kb pseudo dual-port Block RAM',
    ports: ['CLKW', 'CEW', 'CLKR', 'CER', 'OCER', 'RST', 'DATA_WIDTH_W', 'DATA_WIDTH_R'],
  },
  TRELLIS_FF: {
    detail: 'ECP5 flip-flop primitive',
    ports: ['CLK', 'LSR', 'CE', 'DI', 'Q', 'GSR', 'CEMUX', 'CLKMUX', 'LSRMUX', 'REGSET', 'SRMODE'],
  },
  LUT4: {
    detail: 'ECP5 4-input lookup table',
    ports: ['A', 'B', 'C', 'D', 'Z', 'INIT'],
  },
  OBUF: {
    detail: 'ECP5 output buffer primitive',
    ports: ['I', 'O'],
  },
  IBUF: {
    detail: 'ECP5 input buffer primitive',
    ports: ['I', 'O'],
  },
  BB: {
    detail: 'ECP5 bidirectional I/O buffer',
    ports: ['I', 'T', 'O', 'B'],
  },
  ODDRX1F: {
    detail: 'ECP5 output DDR register',
    ports: ['D0', 'D1', 'SCLK', 'RST', 'Q', 'GSR'],
  },
  IDDRX1F: {
    detail: 'ECP5 input DDR register',
    ports: ['D', 'SCLK', 'RST', 'Q0', 'Q1', 'GSR'],
  },
  DCCA: {
    detail: 'ECP5 dynamic clock enable buffer',
    ports: ['CLKI', 'CE', 'CLKO'],
  },
  OSCG: {
    detail: 'ECP5 internal oscillator primitive',
    ports: ['OSC', 'DIV'],
  },
  GSR: {
    detail: 'ECP5 global set/reset primitive',
    ports: ['GSR'],
  },
  PUR: {
    detail: 'ECP5 power-up reset primitive',
    ports: ['PUR'],
  },
  TRELLIS_SLICE: {
    detail: 'ECP5 logic slice primitive',
    ports: ['A0', 'B0', 'C0', 'D0', 'F0', 'Q0', 'CLK', 'LSR', 'CE'],
  },
};

const SNIPPET_ITEMS: VerilogCompletionItem[] = [
  {
    label: 'always_posedge',
    insertText: 'always @(posedge clk) begin\n  \nend',
    kind: 'snippet',
    detail: 'Synchronous posedge block',
    caretOffset: 30,
  },
  {
    label: 'always_rst',
    insertText:
      'always @(posedge clk or negedge rst_n) begin\n  if (!rst_n) begin\n    \n  end else begin\n    \n  end\nend',
    kind: 'snippet',
    detail: 'Sync block with active-low rst_n',
    caretOffset: 69,
  },
  {
    label: 'always_comb',
    insertText: 'always @(*) begin\n  \nend',
    kind: 'snippet',
    detail: 'Combinational Verilog-2001 block',
    caretOffset: 20,
  },
  {
    label: 'case_stmt',
    insertText: 'case (sel)\n  default: ;\nendcase',
    kind: 'snippet',
    detail: 'Case statement with default',
    caretOffset: 6,
  },
  {
    label: 'assign_stmt',
    insertText: 'assign out = in;',
    kind: 'snippet',
    detail: 'Continuous net assignment',
    caretOffset: 7,
  },
  {
    label: 'for_gen',
    insertText:
      'genvar i;\ngenerate\n  for (i = 0; i < N; i = i + 1) begin : gen_blk\n    \n  end\nendgenerate',
    kind: 'snippet',
    detail: 'Generate-for loop block',
    caretOffset: 77,
  },
  {
    label: 'param_int',
    insertText: 'parameter integer NAME = 0',
    kind: 'snippet',
    detail: 'Integer parameter declaration',
    caretOffset: 18,
  },
  {
    label: 'localparam_int',
    insertText: 'localparam integer NAME = 0;',
    kind: 'snippet',
    detail: 'Integer localparam declaration',
    caretOffset: 19,
  },
  {
    label: 'module_tpl',
    insertText:
      'module my_module (\n  input  wire clk,\n  output wire out\n);\n  \nendmodule',
    kind: 'snippet',
    detail: 'Verilog-2001 module skeleton',
    caretOffset: 7,
  },
];

function stripCommentsAndStrings(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length))
    .replace(/"(?:\\.|[^"\\])*"/g, (m) => ' '.repeat(m.length));
}

function isInsideCommentOrString(code: string, cursorOffset: number): boolean {
  let i = 0;
  let inLineComment = false;
  let inBlockComment = false;
  let inString = false;

  while (i < cursorOffset && i < code.length) {
    const ch = code[i];
    const next = code[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      i++;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 2;
        continue;
      }
      i++;
      continue;
    }
    if (inString) {
      if (ch === '\\' && i + 1 < code.length) {
        i += 2;
        continue;
      }
      if (ch === '"' || ch === '\n') inString = false;
      i++;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 2;
      continue;
    }
    if (ch === '"') {
      inString = true;
      i++;
      continue;
    }
    i++;
  }

  return inLineComment || inBlockComment || inString;
}

/**
 * Extracts real declared symbols directly from the current Verilog buffer
 * (zero invented names).
 */
export function extractVerilogSymbols(code: string): VerilogCompletionItem[] {
  const clean = stripCommentsAndStrings(code);
  const items: VerilogCompletionItem[] = [];
  const seen = new Set<string>();

  const push = (item: VerilogCompletionItem) => {
    if (!item.label || seen.has(item.label)) return;
    seen.add(item.label);
    items.push(item);
  };

  // Parameters & localparams
  const paramRe =
    /\b(?:parameter|localparam)\s+(?:integer|real|time|signed|unsigned)?\s*(?:\[[^\]]*\]\s*)?([a-zA-Z_][a-zA-Z0-9_$]*)\s*=\s*([^,);]+)/g;
  let pm: RegExpExecArray | null;
  while ((pm = paramRe.exec(clean)) !== null) {
    push({
      label: pm[1],
      insertText: pm[1],
      kind: 'param',
      detail: `param = ${pm[2].trim().slice(0, 24)}`,
    });
  }

  // ANSI & non-ANSI port declarations
  const portRe =
    /\b(input|output|inout)[ \t]+(?:(wire|reg|logic)[ \t]+)?(?:signed[ \t]+|unsigned[ \t]+)?(\[[^\]]*\][ \t]*)?([a-zA-Z_][a-zA-Z0-9_$, \t]*)/g;
  let portM: RegExpExecArray | null;
  while ((portM = portRe.exec(clean)) !== null) {
    const dir = portM[1];
    const netKind = portM[2] || 'wire';
    const width = portM[3] ? `${portM[3].trim()} ` : '';
    const listStr = portM[4].split(/[;=)]/)[0];
    for (const part of listStr.split(',')) {
      const id = part.trim().split(/\s+/)[0];
      if (!id || !/^[a-zA-Z_][a-zA-Z0-9_$]*$/.test(id)) continue;
      if (['input', 'output', 'inout', 'wire', 'reg', 'logic', 'signed', 'unsigned'].includes(id)) {
        continue;
      }
      push({
        label: id,
        insertText: id,
        kind: 'port',
        detail: `${dir} ${netKind} ${width}`.trim(),
      });
    }
  }

  // Internal wire / reg / integer / genvar declarations
  const sigRe =
    /\b(wire|reg|logic|integer|genvar)\s+(?:signed\s+|unsigned\s+)?(\[[^\]]*\]\s*)?([^;)\n]+);/g;
  let sm: RegExpExecArray | null;
  while ((sm = sigRe.exec(clean)) !== null) {
    const kindWord = sm[1];
    const width = sm[2] ? `${sm[2].trim()} ` : '';
    const isReg = kindWord === 'reg' || kindWord === 'logic';
    for (const rawPart of sm[3].split(',')) {
      const lhs = rawPart.split('=')[0].replace(/\[[^\]]*\]/g, ' ').trim();
      const idM = lhs.match(/^([a-zA-Z_][a-zA-Z0-9_$]*)/);
      if (!idM) continue;
      push({
        label: idM[1],
        insertText: idM[1],
        kind: isReg ? 'reg' : 'wire',
        detail: `${kindWord} ${width}`.trim(),
      });
    }
  }

  // Functions & tasks
  const fnRe =
    /\b(function|task)\s+(?:automatic\s+)?(?:\[[^\]]*\]\s*)?(?:integer\s+|real\s+)?([a-zA-Z_][a-zA-Z0-9_$]*)/g;
  let fm: RegExpExecArray | null;
  while ((fm = fnRe.exec(clean)) !== null) {
    push({
      label: fm[2],
      insertText: fm[2],
      kind: 'func',
      detail: fm[1],
    });
  }

  // Module / primitive instances (so user can reference instance names if needed)
  const instRe =
    /^\s*([a-zA-Z_][a-zA-Z0-9_$]*)\s+(?:#\s*\([\s\S]*?\)\s*)?([a-zA-Z_][a-zA-Z0-9_$]*)\s*\(/gm;
  let im: RegExpExecArray | null;
  while ((im = instRe.exec(clean)) !== null) {
    const modType = im[1];
    if (
      ['module', 'if', 'else', 'for', 'while', 'case', 'casex', 'casez', 'always', 'function', 'task'].includes(
        modType
      )
    ) {
      continue;
    }
    push({
      label: im[2],
      insertText: im[2],
      kind: 'inst',
      detail: `instance of ${modType}`,
    });
  }

  return items;
}

/**
 * Finds the enclosing primitive/module type name when cursor is inside a `.PORT(...)` connection.
 */
function findEnclosingPrimitive(codeBeforeCursor: string): string | null {
  const clean = stripCommentsAndStrings(codeBeforeCursor);
  // Look backwards for the nearest unmatched `(` and capture the preceding primitive name
  let depth = 0;
  let unmatchedIdx = -1;
  for (let i = clean.length - 1; i >= 0; i--) {
    const ch = clean[i];
    if (ch === ')') depth++;
    else if (ch === '(') {
      if (depth === 0) {
        unmatchedIdx = i;
        break;
      }
      depth--;
    }
  }
  if (unmatchedIdx < 0) return null;

  const beforeParen = clean.slice(Math.max(0, unmatchedIdx - 500), unmatchedIdx).trimEnd();
  // Case 1: `EHXPLLL #(` (parameter list)
  const paramHdr = beforeParen.match(/([A-Z][A-Z0-9_]*)\s*#$/);
  if (paramHdr && ECP5_PRIMITIVES_INFO[paramHdr[1]]) return paramHdr[1];

  // Case 2: `EHXPLLL #(...) pll_inst (` (port list)
  const instWithParam = beforeParen.match(
    /([A-Z][A-Z0-9_]*)\s*#\s*\([\s\S]*\)\s*[a-zA-Z_][a-zA-Z0-9_$]*$/
  );
  if (instWithParam && ECP5_PRIMITIVES_INFO[instWithParam[1]]) return instWithParam[1];

  // Case 3: `LUT4 u0 (` (port list without params)
  const instSimple = beforeParen.match(/([A-Z][A-Z0-9_]*)\s+[a-zA-Z_][a-zA-Z0-9_$]*$/);
  if (instSimple && ECP5_PRIMITIVES_INFO[instSimple[1]]) return instSimple[1];

  return null;
}

/**
 * Returns grounded, context-aware Verilog-2001 autocomplete suggestions for the
 * current caret position. Returns empty list inside comments/strings.
 */
export function getVerilogCompletions(
  code: string,
  cursorOffset: number,
  options?: { force?: boolean; maxItems?: number }
): CompletionQueryResult {
  const maxItems = options?.maxItems ?? 12;
  const force = Boolean(options?.force);

  if (isInsideCommentOrString(code, cursorOffset)) {
    return { items: [], replaceStart: cursorOffset, replaceEnd: cursorOffset, prefix: '' };
  }

  const before = code.slice(0, cursorOffset);

  // Match active token (including leading `.`, `` ` ``, or `$`)
  const tokMatch = before.match(/([.`$]?[a-zA-Z0-9_]*)$/);
  const fullTok = tokMatch ? tokMatch[1] : '';
  const replaceStart = cursorOffset - fullTok.length;
  const replaceEnd = cursorOffset;

  // Special trigger 1: Compiler directive starting with `` ` ``
  if (fullTok.startsWith('`')) {
    const lower = fullTok.toLowerCase();
    const items = DIRECTIVE_ITEMS.filter((d) => d.label.toLowerCase().startsWith(lower)).map(
      (d): VerilogCompletionItem => ({
        label: d.label,
        insertText: d.label,
        kind: 'directive',
        detail: d.detail,
      })
    );
    return { items: items.slice(0, maxItems), replaceStart, replaceEnd, prefix: fullTok };
  }

  // Special trigger 2: System function starting with `$`
  if (fullTok.startsWith('$')) {
    const lower = fullTok.toLowerCase();
    const items = SYSTEM_ITEMS.filter((s) => s.label.toLowerCase().startsWith(lower)).map(
      (s): VerilogCompletionItem => ({
        label: s.label,
        insertText: s.insertText,
        kind: 'system',
        detail: s.detail,
        caretOffset: s.caretOffset,
      })
    );
    return { items: items.slice(0, maxItems), replaceStart, replaceEnd, prefix: fullTok };
  }

  // Special trigger 3: Named port/parameter `.PORT` inside known ECP5 primitive
  if (fullTok.startsWith('.')) {
    const portPrefix = fullTok.slice(1).toLowerCase();
    const primName = findEnclosingPrimitive(before.slice(0, replaceStart));
    if (primName) {
      const info = ECP5_PRIMITIVES_INFO[primName];
      const items = info.ports
        .filter((p) => p.toLowerCase().startsWith(portPrefix))
        .map((p): VerilogCompletionItem => ({
          label: `.${p}`,
          insertText: `.${p}()`,
          kind: 'pin',
          detail: `${primName} port/param`,
          caretOffset: p.length + 2,
        }));
      return { items: items.slice(0, maxItems), replaceStart, replaceEnd, prefix: fullTok };
    }
    return { items: [], replaceStart, replaceEnd, prefix: fullTok };
  }

  // Standard identifier/keyword completion
  if (!fullTok || (!force && fullTok.length < 2) || /^[0-9]/.test(fullTok)) {
    if (!force) {
      return { items: [], replaceStart: cursorOffset, replaceEnd: cursorOffset, prefix: '' };
    }
  }

  const lowerPrefix = fullTok.toLowerCase();
  const localSymbols = extractVerilogSymbols(code);

  const pool: VerilogCompletionItem[] = [
    ...localSymbols,
    ...Object.entries(ECP5_PRIMITIVES_INFO).map(
      ([name, info]): VerilogCompletionItem => ({
        label: name,
        insertText: name,
        kind: 'primitive',
        detail: info.detail,
      })
    ),
    ...KEYWORD_ITEMS.map(
      (k): VerilogCompletionItem => ({
        label: k.label,
        insertText: k.insertText ?? k.label,
        kind: 'keyword',
        detail: k.detail,
      })
    ),
    ...SNIPPET_ITEMS,
  ];

  // Filter & rank: exact prefix match first, local symbols prioritized above keywords
  const seen = new Set<string>();
  const ranked: Array<{ item: VerilogCompletionItem; score: number }> = [];

  for (const item of pool) {
    const key = `${item.kind}:${item.label}`;
    if (seen.has(key)) continue;
    const lowerLabel = item.label.toLowerCase();

    if (fullTok && !force && lowerLabel === lowerPrefix && item.kind !== 'snippet') {
      continue;
    }

    let matchScore = -1;
    if (!fullTok) {
      matchScore = 10;
    } else if (lowerLabel.startsWith(lowerPrefix)) {
      matchScore = item.label.startsWith(fullTok) ? 100 : 85;
    } else if (fullTok.length >= 2 && lowerLabel.includes(lowerPrefix)) {
      matchScore = 40;
    }
    if (matchScore < 0) continue;

    const kindBoost =
      item.kind === 'port'
        ? 30
        : item.kind === 'reg' || item.kind === 'wire'
        ? 28
        : item.kind === 'param'
        ? 25
        : item.kind === 'snippet'
        ? 18
        : item.kind === 'primitive'
        ? 15
        : item.kind === 'keyword'
        ? 12
        : 8;

    seen.add(key);
    ranked.push({ item, score: matchScore + kindBoost });
  }

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.item.label.localeCompare(b.item.label);
  });

  return {
    items: ranked.slice(0, maxItems).map((r) => r.item),
    replaceStart,
    replaceEnd,
    prefix: fullTok,
  };
}
