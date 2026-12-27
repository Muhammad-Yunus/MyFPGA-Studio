import { detectUnmappedIce40Primitives, VERILOG_RESERVED_KEYWORDS } from './verilogParser';

export type VerilogDiagnosticSeverity = 'error' | 'warning';

export interface VerilogDiagnostic {
  line: number; // 1-based
  column: number; // 1-based
  endColumn: number; // 1-based, exclusive
  severity: VerilogDiagnosticSeverity;
  code: string;
  message: string;
  suggestion?: string;
}

const STATEMENT_KEYWORDS = [
  'module',
  'endmodule',
  'input',
  'output',
  'inout',
  'wire',
  'reg',
  'logic',
  'integer',
  'genvar',
  'parameter',
  'localparam',
  'assign',
  'always',
  'always_ff',
  'always_comb',
  'initial',
  'begin',
  'end',
  'if',
  'else',
  'case',
  'casex',
  'casez',
  'endcase',
  'default',
  'for',
  'while',
  'repeat',
  'generate',
  'endgenerate',
  'function',
  'endfunction',
  'task',
  'endtask',
  'posedge',
  'negedge',
  'signed',
  'unsigned',
];

const HEADER_PORT_KEYWORDS = ['input', 'output', 'inout', 'wire', 'reg', 'logic', 'signed', 'unsigned'];

const ECP5_AND_VERILOG_PRIMITIVES = new Set([
  'EHXPLLL',
  'DP16KD',
  'PDPW16KD',
  'TRELLIS_FF',
  'TRELLIS_SLICE',
  'LUT4',
  'OBUF',
  'IBUF',
  'BB',
  'ODDRX1F',
  'IDDRX1F',
  'ODDRX2F',
  'DCCA',
  'OSCG',
  'GSR',
  'PUR',
  'and',
  'nand',
  'or',
  'nor',
  'xor',
  'xnor',
  'buf',
  'not',
  'bufif0',
  'bufif1',
  'notif0',
  'notif1',
]);

const KNOWN_DIRECTIVES = new Set([
  'timescale',
  'default_nettype',
  'define',
  'undef',
  'ifdef',
  'ifndef',
  'elsif',
  'else',
  'endif',
  'include',
  'line',
  'resetall',
  'celldefine',
  'endcelldefine',
  'unconnected_drive',
  'nounconnected_drive',
  'pragma',
  'begin_keywords',
  'end_keywords',
]);

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 3;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const dp: number[] = new Array(rows * cols).fill(0);
  for (let i = 0; i < rows; i++) dp[i * cols] = i;
  for (let j = 0; j < cols; j++) dp[j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i * cols + j] = Math.min(
        dp[(i - 1) * cols + j] + 1,
        dp[i * cols + (j - 1)] + 1,
        dp[(i - 1) * cols + (j - 1)] + cost
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        dp[i * cols + j] = Math.min(dp[i * cols + j], dp[(i - 2) * cols + (j - 2)] + 1);
      }
    }
  }
  return dp[(rows - 1) * cols + (cols - 1)];
}

function findClosest(word: string, candidates: Iterable<string>, maxDist = 2): string | null {
  if (word.length < 2) return null;
  const lower = word.toLowerCase();
  let best: string | null = null;
  let bestDist = maxDist + 1;
  for (const cand of candidates) {
    if (cand === word) return null;
    // Avoid noisy suggestions for very short unrelated words
    const allowed = cand.length <= 3 ? 1 : maxDist;
    const dist = levenshtein(lower, cand.toLowerCase());
    if (dist > 0 && dist <= allowed && dist < bestDist) {
      bestDist = dist;
      best = cand;
    }
  }
  return best;
}

/**
 * Replaces comments and string contents with spaces while preserving newlines
 * and exact 1-based line/column positions. Also reports unclosed comments/strings.
 */
function maskCommentsAndStrings(
  source: string,
  diagnostics: VerilogDiagnostic[]
): string {
  const chars = source.split('');
  let i = 0;
  let line = 1;
  let col = 1;
  let inBlockComment = false;
  let blockStartLine = 1;
  let blockStartCol = 1;

  while (i < chars.length) {
    const ch = chars[i];
    const next = chars[i + 1];

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        chars[i] = ' ';
        chars[i + 1] = ' ';
        inBlockComment = false;
        i += 2;
        col += 2;
        continue;
      }
      if (ch === '\n') {
        line++;
        col = 1;
      } else {
        chars[i] = ' ';
        col++;
      }
      i++;
      continue;
    }

    if (ch === '/' && next === '*') {
      inBlockComment = true;
      blockStartLine = line;
      blockStartCol = col;
      chars[i] = ' ';
      chars[i + 1] = ' ';
      i += 2;
      col += 2;
      continue;
    }

    if (ch === '/' && next === '/') {
      while (i < chars.length && chars[i] !== '\n') {
        chars[i] = ' ';
        i++;
        col++;
      }
      continue;
    }

    if (ch === '"') {
      const strStartLine = line;
      const strStartCol = col;
      chars[i] = '"';
      i++;
      col++;
      let closed = false;
      while (i < chars.length) {
        if (chars[i] === '\n') {
          break;
        }
        if (chars[i] === '\\' && i + 1 < chars.length && chars[i + 1] !== '\n') {
          chars[i] = ' ';
          chars[i + 1] = ' ';
          i += 2;
          col += 2;
          continue;
        }
        if (chars[i] === '"') {
          chars[i] = '"';
          closed = true;
          i++;
          col++;
          break;
        }
        chars[i] = ' ';
        i++;
        col++;
      }
      if (!closed) {
        diagnostics.push({
          line: strStartLine,
          column: strStartCol,
          endColumn: col,
          severity: 'error',
          code: 'unclosed-string',
          message: 'Unterminated string literal — missing closing quote (").',
        });
      }
      continue;
    }

    if (ch === '\n') {
      line++;
      col = 1;
    } else {
      col++;
    }
    i++;
  }

  if (inBlockComment) {
    diagnostics.push({
      line: blockStartLine,
      column: blockStartCol,
      endColumn: blockStartCol + 2,
      severity: 'error',
      code: 'unclosed-comment',
      message: 'Unclosed block comment — missing closing "*/".',
    });
  }

  return chars.join('');
}

/**
 * Replaces Verilog-2001 attributes (* ... *) with spaces while preserving
 * newlines and exact 1-based line/column offsets.
 */
function maskAttributes(source: string): string {
  const chars = source.split('');
  let i = 0;
  while (i < chars.length) {
    if (chars[i] === '(' && chars[i + 1] === '*') {
      // Ignore `(*)` event sensitivity wildcard (e.g. `always @(*)`)
      if (chars[i + 2] === ')') {
        i += 3;
        continue;
      }
      // Look ahead for a matching `*)` before masking so an unclosed `(*` never eats the file
      const closeIdx = source.indexOf('*)', i + 2);
      if (closeIdx === -1) {
        i += 2;
        continue;
      }
      for (let k = i; k < closeIdx + 2; k++) {
        if (chars[k] !== '\n') {
          chars[k] = ' ';
        }
      }
      i = closeIdx + 2;
      continue;
    }
    i++;
  }
  return chars.join('');
}

function matchesProcAssign(text: string): boolean {
  let i = 0;
  const s = text.trimStart();
  if (s.startsWith('{')) {
    let depth = 0;
    while (i < s.length) {
      if (s[i] === '{') depth++;
      else if (s[i] === '}') {
        depth--;
        if (depth === 0) {
          i++;
          break;
        }
      }
      i++;
    }
    if (depth !== 0) return false;
  } else {
    const idM = s.match(/^[a-zA-Z_][a-zA-Z0-9_$]*/);
    if (!idM) return false;
    i = idM[0].length;
    // Allow zero or more possibly-nested [...] slices
    while (i < s.length) {
      while (i < s.length && /\s/.test(s[i])) i++;
      if (s[i] !== '[') break;
      let bDepth = 0;
      while (i < s.length) {
        if (s[i] === '[') bDepth++;
        else if (s[i] === ']') {
          bDepth--;
          if (bDepth === 0) {
            i++;
            break;
          }
        }
        i++;
      }
      if (bDepth !== 0) return false;
    }
  }
  const rest = s.slice(i);
  return /^\s*(<=|=)(?!=)/.test(rest);
}

function stripLeadingBalancedParens(text: string): { rest: string; balanced: boolean } | null {
  const trimmed = text.trimStart();
  if (!trimmed.startsWith('(')) return null;
  let depth = 0;
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === '(') depth++;
    else if (trimmed[i] === ')') {
      depth--;
      if (depth === 0) {
        return { rest: trimmed.slice(i + 1), balanced: true };
      }
    }
  }
  return { rest: '', balanced: false };
}

function findTopLevelColon(text: string): number {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    else if (ch === '?') depth++;
    else if (ch === ':' && depth > 0) depth--;
    else if (ch === ':' && depth === 0) return i;
  }
  return -1;
}

function hasUnbalancedOpenDelim(text: string): boolean {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
  }
  return depth > 0;
}

function deltaDelimDepth(text: string): number {
  let delta = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' || ch === '[' || ch === '{') delta++;
    else if (ch === ')' || ch === ']' || ch === '}') delta--;
  }
  return delta;
}

function validateSizedLiteral(
  token: string,
  line: number,
  column: number,
  diagnostics: VerilogDiagnostic[]
): void {
  const m = token.match(/^(\d*)'([sS]?)([a-zA-Z])([0-9a-zA-Z_?]*)$/);
  if (!m) return;
  const [, widthStr, , baseChar, digitsRaw] = m;
  const base = baseChar.toLowerCase();
  const digits = digitsRaw.replace(/_/g, '');

  if (!['b', 'd', 'h', 'o'].includes(base)) {
    diagnostics.push({
      line,
      column,
      endColumn: column + token.length,
      severity: 'error',
      code: 'invalid-radix',
      message: `Invalid numeric radix '${baseChar}' in literal '${token}'. Use 'b, 'd, 'h, or 'o.`,
    });
    return;
  }

  if (!digits) {
    diagnostics.push({
      line,
      column,
      endColumn: column + token.length,
      severity: 'error',
      code: 'empty-literal',
      message: `Missing digits in numeric literal '${token}'.`,
    });
    return;
  }

  const validRegex =
    base === 'b'
      ? /^[01xzXZ?]+$/
      : base === 'o'
      ? /^[0-7xzXZ?]+$/
      : base === 'd'
      ? /^([0-9]+|[xzXZ?])$/
      : /^[0-9a-fA-FxzXZ?]+$/;

  if (!validRegex.test(digits)) {
    const baseName =
      base === 'b' ? 'binary' : base === 'o' ? 'octal' : base === 'd' ? 'decimal' : 'hexadecimal';
    diagnostics.push({
      line,
      column,
      endColumn: column + token.length,
      severity: 'error',
      code: 'invalid-literal-digit',
      message: `Invalid ${baseName} digit in literal '${token}'.`,
    });
    return;
  }

  if (widthStr && Number(widthStr) === 0) {
    diagnostics.push({
      line,
      column,
      endColumn: column + token.length,
      severity: 'error',
      code: 'zero-width-literal',
      message: `Zero-width literal '${token}' is not synthesizable in Verilog-2001.`,
    });
  }
}

interface ModuleScope {
  name: string;
  startLine: number;
  startCol: number;
  endLine: number;
  headerStartIdx: number;
  headerEndIdx: number;
  bodyStartIdx: number;
  bodyEndIdx: number;
  decls: Set<string>;
  inputs: Set<string>;
  outputs: Set<string>;
  regs: Set<string>;
  wires: Set<string>;
  params: Set<string>;
  instances: Set<string>;
}

function indexToLineCol(source: string, index: number): { line: number; col: number } {
  let line = 1;
  let col = 1;
  for (let i = 0; i < index && i < source.length; i++) {
    if (source[i] === '\n') {
      line++;
      col = 1;
    } else {
      col++;
    }
  }
  return { line, col };
}

function addIdentifierList(
  listText: string,
  targetSets: Array<Set<string>>,
  lineOffset: number,
  moduleName: string,
  allDecls: Set<string>,
  diagnostics: VerilogDiagnostic[],
  isPort = false
): void {
  // Split on top-level commas (ignore commas inside [...] or (...))
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < listText.length; i++) {
    const ch = listText[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  parts.push(cur);

  for (const rawPart of parts) {
    // Strip initialization `= expr` and array dimensions `[...]`
    const lhs = rawPart.split('=')[0].trim().replace(/\[[^\]]*\]/g, ' ').trim();
    const idMatch = lhs.match(/^([a-zA-Z_][a-zA-Z0-9_$]*)/);
    if (!idMatch) continue;
    const id = idMatch[1];
    if (VERILOG_RESERVED_KEYWORDS.has(id)) continue;
    if (isPort && allDecls.has(id)) {
      diagnostics.push({
        line: lineOffset,
        column: 1,
        endColumn: 1 + id.length,
        severity: 'error',
        code: 'duplicate-port',
        message: `Duplicate port '${id}' declared in module '${moduleName}'.`,
      });
    }
    allDecls.add(id);
    for (const set of targetSets) set.add(id);
  }
}

/**
 * Fast, line-accurate Verilog-2001 linter for live feedback in the right-panel
 * inspector and full-screen expanded editor. Supports multi-module files.
 */
export function lintVerilogSource(source: string): VerilogDiagnostic[] {
  const diagnostics: VerilogDiagnostic[] = [];
  if (!source || !source.trim()) {
    return diagnostics;
  }

  const masked = maskCommentsAndStrings(source, diagnostics);
  const lines = masked.split('\n');

  // 1. Collect macro names & check compiler directives and sized numeric literals
  const macroNames = new Set<string>();
  const defineRe = /^\s*`define\s+([a-zA-Z_][a-zA-Z0-9_]*)/;
  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    const lineNo = i + 1;
    const defMatch = lineText.match(defineRe);
    if (defMatch) {
      macroNames.add(defMatch[1]);
    }

    // Check unknown compiler directives
    const dirRe = /`([a-zA-Z_][a-zA-Z0-9_]*)/g;
    let dm: RegExpExecArray | null;
    while ((dm = dirRe.exec(lineText)) !== null) {
      const dir = dm[1];
      if (!KNOWN_DIRECTIVES.has(dir) && !macroNames.has(dir)) {
        const hint = findClosest(dir, KNOWN_DIRECTIVES, 2);
        // Only warn if it looks like a misspelled directive at start of line
        if (hint && /^\s*`/.test(lineText.slice(0, dm.index + 1))) {
          diagnostics.push({
            line: lineNo,
            column: dm.index + 1,
            endColumn: dm.index + 1 + dm[0].length,
            severity: 'error',
            code: 'unknown-directive',
            message: `Unknown compiler directive '\`${dir}'. Did you mean '\`${hint}'?`,
            suggestion: `\`${hint}`,
          });
        }
      }
    }

    // Check sized numeric literals (e.g., 4'b102, 8'hZZg, 4'b)
    const litRe = /\b(\d*'[sS]?[a-zA-Z][0-9a-zA-Z_?]*)/g;
    let lm: RegExpExecArray | null;
    while ((lm = litRe.exec(lineText)) !== null) {
      // Make sure it's not preceded by `'` or identifier
      validateSizedLiteral(lm[1], lineNo, lm.index + 1, diagnostics);
    }

    // Catch standalone incomplete sized literal like `4'` with nothing after quote
    const bareQuoteRe = /\b(\d+')(?![sSbBdDhHoOa-zA-Z0-9_])/g;
    let bm: RegExpExecArray | null;
    while ((bm = bareQuoteRe.exec(lineText)) !== null) {
      diagnostics.push({
        line: lineNo,
        column: bm.index + 1,
        endColumn: bm.index + 1 + bm[1].length,
        severity: 'error',
        code: 'incomplete-literal',
        message: `Incomplete sized literal '${bm[1]}' — missing radix and digits (e.g. ${bm[1]}b0).`,
      });
    }

    // Catch invalid `assign ... <= ...;`
    if (/^\s*assign\b/.test(lineText) && /<=/.test(lineText)) {
      const idx = lineText.indexOf('<=');
      diagnostics.push({
        line: lineNo,
        column: idx + 1,
        endColumn: idx + 3,
        severity: 'error',
        code: 'nonblocking-in-assign',
        message: `Invalid non-blocking operator '<=' in continuous 'assign' statement. Use '=' instead.`,
        suggestion: '=',
      });
    }

    // Catch empty assign RHS: `assign foo = ;`
    const emptyAssign = lineText.match(/^\s*assign\s+[a-zA-Z_][\w$[\]:]*\s*=\s*;/);
    if (emptyAssign) {
      const eqIdx = lineText.indexOf('=');
      diagnostics.push({
        line: lineNo,
        column: eqIdx + 1,
        endColumn: eqIdx + 2,
        severity: 'error',
        code: 'empty-assign',
        message: 'Missing expression on the right-hand side of assignment.',
      });
    }
  }

  // 2. Check unmatched delimiters (), [], {} across the file
  const delimStack: Array<{ ch: string; line: number; col: number }> = [];
  const matchingOpen: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  const matchingClose: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    const lineNo = i + 1;
    // Skip preprocessor lines when checking delimiters
    if (/^\s*`/.test(lineText)) continue;
    for (let j = 0; j < lineText.length; j++) {
      const ch = lineText[j];
      if (ch === '(' || ch === '[' || ch === '{') {
        delimStack.push({ ch, line: lineNo, col: j + 1 });
      } else if (ch === ')' || ch === ']' || ch === '}') {
        const top = delimStack[delimStack.length - 1];
        if (!top || top.ch !== matchingOpen[ch]) {
          diagnostics.push({
            line: lineNo,
            column: j + 1,
            endColumn: j + 2,
            severity: 'error',
            code: 'unmatched-delimiter',
            message: top
              ? `Mismatched delimiter '${ch}' — expected '${matchingClose[top.ch]}' for '${top.ch}' opened at line ${top.line}.`
              : `Unexpected closing '${ch}' with no matching '${matchingOpen[ch]}'.`,
          });
        } else {
          delimStack.pop();
        }
      }
    }
  }
  for (const unclosed of delimStack) {
    diagnostics.push({
      line: unclosed.line,
      column: unclosed.col,
      endColumn: unclosed.col + 1,
      severity: 'error',
      code: 'unclosed-delimiter',
      message: `Unclosed '${unclosed.ch}' — missing matching '${matchingClose[unclosed.ch]}'.`,
    });
  }

  // 3. Check block keyword pairs (module/endmodule, begin/end, case/endcase, generate/endgenerate, function/endfunction, task/endtask)
  const blockPairs: Array<{
    open: RegExp;
    close: RegExp;
    openName: string;
    closeName: string;
  }> = [
    { open: /\bmodule\b/g, close: /\bendmodule\b/g, openName: 'module', closeName: 'endmodule' },
    { open: /\bbegin\b/g, close: /\bend\b/g, openName: 'begin', closeName: 'end' },
    { open: /\b(?:case|casex|casez)\b/g, close: /\bendcase\b/g, openName: 'case', closeName: 'endcase' },
    { open: /\bgenerate\b/g, close: /\bendgenerate\b/g, openName: 'generate', closeName: 'endgenerate' },
    { open: /\bfunction\b/g, close: /\bendfunction\b/g, openName: 'function', closeName: 'endfunction' },
    { open: /\btask\b/g, close: /\bendtask\b/g, openName: 'task', closeName: 'endtask' },
  ];

  for (const pair of blockPairs) {
    const stack: Array<{ line: number; col: number; word: string }> = [];
    for (let i = 0; i < lines.length; i++) {
      const lineText = lines[i];
      if (/^\s*`/.test(lineText)) continue;
      const lineNo = i + 1;
      const events: Array<{ idx: number; kind: 'open' | 'close'; word: string }> = [];

      pair.open.lastIndex = 0;
      let om: RegExpExecArray | null;
      while ((om = pair.open.exec(lineText)) !== null) {
        events.push({ idx: om.index, kind: 'open', word: om[0] });
      }
      pair.close.lastIndex = 0;
      let cm: RegExpExecArray | null;
      while ((cm = pair.close.exec(lineText)) !== null) {
        events.push({ idx: cm.index, kind: 'close', word: cm[0] });
      }
      events.sort((a, b) => a.idx - b.idx);

      for (const ev of events) {
        if (ev.kind === 'open') {
          stack.push({ line: lineNo, col: ev.idx + 1, word: ev.word });
        } else if (stack.length === 0) {
          diagnostics.push({
            line: lineNo,
            column: ev.idx + 1,
            endColumn: ev.idx + 1 + ev.word.length,
            severity: 'error',
            code: `extra-${pair.closeName}`,
            message: `Unexpected '${ev.word}' without a matching '${pair.openName}'.`,
          });
        } else {
          stack.pop();
        }
      }
    }
    for (const unclosed of stack) {
      diagnostics.push({
        line: unclosed.line,
        column: unclosed.col,
        endColumn: unclosed.col + unclosed.word.length,
        severity: 'error',
        code: `missing-${pair.closeName}`,
        message: `Unclosed '${unclosed.word}' — missing closing '${pair.closeName}'.`,
      });
    }
  }

  // 4. Detect misspelled module/statement keywords & missing module declaration
  const hasAnyCode = lines.some((l) => l.trim() && !/^\s*`/.test(l));
  const moduleMatches = Array.from(masked.matchAll(/\bmodule\s+([a-zA-Z0-9_$]*)/g));

  // Detect misspelled keywords at start of line (e.g. `moduel`, `asign`, `endmoduel`, `ouptut`, `wrie`, `alwyas`)
  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    const lineNo = i + 1;
    if (/^\s*`/.test(lineText) || !lineText.trim()) continue;

    // Leading token typo check
    const leadMatch = lineText.match(/^(\s*)([a-zA-Z_][a-zA-Z0-9_$]*)(\s+|$|;|#|\()/);
    if (leadMatch) {
      const col = leadMatch[1].length + 1;
      const word = leadMatch[2];
      const lower = word.toLowerCase();
      const rest = lineText.slice(leadMatch[0].length);

      if (!VERILOG_RESERVED_KEYWORDS.has(word) && !ECP5_AND_VERILOG_PRIMITIVES.has(word)) {
        // Strong typo checks:
        // (a) Keyword starting module or ending module (e.g. `moduel foo (`, `endmoduel`)
        const isStandalone = rest.trim() === '' && !/[=;]/.test(lineText);
        const isAfterSpaceDecl = /^\s+/.test(leadMatch[3]) && !/^[=(]/.test(rest.trim());
        if (lower !== word && STATEMENT_KEYWORDS.includes(lower)) {
          diagnostics.push({
            line: lineNo,
            column: col,
            endColumn: col + word.length,
            severity: 'error',
            code: 'keyword-case',
            message: `Verilog keyword '${word}' is case-sensitive. Did you mean '${lower}'?`,
            suggestion: lower,
          });
        } else if (isStandalone && ['endmodule', 'begin', 'end', 'endcase', 'endgenerate', 'endfunction', 'endtask', 'else', 'default'].includes(findClosest(word, STATEMENT_KEYWORDS, 2) || '')) {
          const hint = findClosest(word, STATEMENT_KEYWORDS, 2)!;
          // Make sure it's not a plain signal name before a `=` on next line or inside port list
          if (hint !== 'end' || word.length >= 2) {
            diagnostics.push({
              line: lineNo,
              column: col,
              endColumn: col + word.length,
              severity: 'error',
              code: 'keyword-typo',
              message: `Unknown keyword '${word}'. Did you mean '${hint}'?`,
              suggestion: hint,
            });
          }
        } else if (isAfterSpaceDecl) {
          // Only flag as a keyword typo when followed by typical keyword syntax
          const hint = findClosest(word, ['module', 'assign', 'always', 'parameter', 'localparam', 'input', 'output', 'inout', 'wire', 'reg', 'logic', 'integer', 'genvar', 'initial', 'generate', 'function', 'task'], 2);
          if (hint) {
            // Skip valid module instantiations like `and_gate u0 (.a(a));` or `wire_mod u1 (...);`
            const looksLikeInstance =
              /^[a-zA-Z_][a-zA-Z0-9_$]*\s*(?:\(|#\s*\()/.test(rest.trim()) &&
              hint !== 'module';
            const looksLikeAssign = /^[a-zA-Z_][\w$[\]:]*\s*=/.test(rest.trim()) && hint === 'assign';
            const looksLikeModuleHdr =
              hint === 'module' && /^[a-zA-Z0-9_$]+\s*(?:\(|#|$)/.test(rest.trim());
            const looksLikePortDecl =
              ['input', 'output', 'inout', 'wire', 'reg', 'logic', 'integer', 'genvar', 'parameter', 'localparam'].includes(hint) &&
              /^(?:wire|reg|logic|signed|unsigned|integer|\[|[a-zA-Z_][a-zA-Z0-9_$]*\s*(?:[,;)=]|[a-zA-Z_][a-zA-Z0-9_$]*\s*[,;)=]))/.test(
                rest.trim()
              );
            const looksLikeAlways = hint === 'always' && /^@\s*\(/.test(rest.trim());

            if (!looksLikeInstance && (looksLikeAssign || looksLikeModuleHdr || looksLikePortDecl || looksLikeAlways)) {
              diagnostics.push({
                line: lineNo,
                column: col,
                endColumn: col + word.length,
                severity: 'error',
                code: 'keyword-typo',
                message: `Misspelled keyword '${word}'. Did you mean '${hint}'?`,
                suggestion: hint,
              });
              // If this line was a port declaration whose module keyword was misspelled above,
              // also check a second modifier word (e.g. `ouptut wrie o3,`).
              if (looksLikePortDecl && moduleMatches.length === 0) {
                const secondMatch = rest.match(/^(\s*)([a-zA-Z_][a-zA-Z0-9_$]*)\s+[a-zA-Z_][a-zA-Z0-9_$]*\s*[,;)=]/);
                if (secondMatch) {
                  const secondWord = secondMatch[2];
                  if (!HEADER_PORT_KEYWORDS.includes(secondWord)) {
                    const secondHint = findClosest(secondWord, HEADER_PORT_KEYWORDS, 2);
                    if (secondHint) {
                      const secondCol = leadMatch[0].length + secondMatch[1].length + 1;
                      diagnostics.push({
                        line: lineNo,
                        column: secondCol,
                        endColumn: secondCol + secondWord.length,
                        severity: 'error',
                        code: 'keyword-typo',
                        message: `Misspelled keyword '${secondWord}'. Did you mean '${secondHint}'?`,
                        suggestion: secondHint,
                      });
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    // Check misspelled `posedge` / `negedge` inside always @(...)
    if (/@\s*\(/.test(lineText)) {
      const edgeWords = lineText.matchAll(/\b([a-zA-Z_]\w*)\s+[a-zA-Z_]/g);
      for (const ew of edgeWords) {
        const w = ew[1];
        if (w === 'posedge' || w === 'negedge' || w === 'or' || w === 'always') continue;
        const hint = findClosest(w, ['posedge', 'negedge'], 2);
        if (hint) {
          const col = (ew.index ?? 0) + 1;
          diagnostics.push({
            line: lineNo,
            column: col,
            endColumn: col + w.length,
            severity: 'error',
            code: 'keyword-typo',
            message: `Unknown sensitivity keyword '${w}'. Did you mean '${hint}'?`,
            suggestion: hint,
          });
        }
      }
    }
  }

  if (hasAnyCode && moduleMatches.length === 0) {
    // Only report missing module if we didn't already report a misspelled `moduel`
    const alreadyFlaggedModuleTypo = diagnostics.some(
      (d) => d.code === 'keyword-typo' && d.suggestion === 'module'
    );
    if (!alreadyFlaggedModuleTypo) {
      diagnostics.push({
        line: 1,
        column: 1,
        endColumn: Math.max(2, (lines[0] || '').length + 1),
        severity: 'error',
        code: 'missing-module',
        message: 'Missing Verilog module declaration (expected: module <name> (...);).',
      });
    }
  }

  // 5. Parse each module scope for header, trailing comma, semicolons, duplicate declarations, and undeclared identifiers
  const declaredModuleNames = new Set<string>();
  for (const mm of moduleMatches) {
    if (mm[1]) declaredModuleNames.add(mm[1]);
  }

  const scopes: ModuleScope[] = [];
  const modStartRe = /\bmodule\s+([a-zA-Z0-9_$]*)/g;
  let ms: RegExpExecArray | null;
  while ((ms = modStartRe.exec(masked)) !== null) {
    const startIdx = ms.index;
    const modName = ms[1];
    const startPos = indexToLineCol(masked, startIdx);

    if (!modName) {
      diagnostics.push({
        line: startPos.line,
        column: startPos.col,
        endColumn: startPos.col + 6,
        severity: 'error',
        code: 'missing-module-name',
        message: 'Missing module name after keyword "module".',
      });
      continue;
    }
    if (/^[0-9]/.test(modName)) {
      diagnostics.push({
        line: startPos.line,
        column: startPos.col + 7,
        endColumn: startPos.col + 7 + modName.length,
        severity: 'error',
        code: 'invalid-module-name',
        message: `Invalid module name '${modName}': identifiers cannot start with a digit.`,
      });
    } else if (VERILOG_RESERVED_KEYWORDS.has(modName)) {
      diagnostics.push({
        line: startPos.line,
        column: startPos.col + 7,
        endColumn: startPos.col + 7 + modName.length,
        severity: 'error',
        code: 'reserved-module-name',
        message: `Module name '${modName}' cannot be a reserved Verilog keyword.`,
      });
    }

    // Find header end ';' before 'endmodule'
    const endModIdx = masked.indexOf('endmodule', startIdx + ms[0].length);
    const bodyEndIdx = endModIdx >= 0 ? endModIdx : masked.length;
    const headerSlice = masked.slice(startIdx, bodyEndIdx);
    const headerSemiRel = headerSlice.indexOf(';');

    if (headerSemiRel === -1) {
      diagnostics.push({
        line: startPos.line,
        column: startPos.col,
        endColumn: startPos.col + ms[0].length,
        severity: 'error',
        code: 'missing-header-semi',
        message: `Module '${modName}' header is missing terminating ';'.`,
      });
      continue;
    }

    const headerEndIdx = startIdx + headerSemiRel + 1;
    const fullHeader = masked.slice(startIdx, headerEndIdx);

    // Check trailing comma right before `);` in port list: `output wire o0, );`
    const trailingCommaMatch = fullHeader.match(/,(\s*)\)\s*;/);
    if (trailingCommaMatch && trailingCommaMatch.index !== undefined) {
      const commaPos = indexToLineCol(masked, startIdx + trailingCommaMatch.index);
      diagnostics.push({
        line: commaPos.line,
        column: commaPos.col,
        endColumn: commaPos.col + 1,
        severity: 'error',
        code: 'trailing-comma',
        message: `Trailing comma ',' before ')' in module '${modName}' port list is invalid in Verilog-2001.`,
      });
    }

    // Check misspelled keywords inside ANSI port list header
    const portParenIdx = fullHeader.lastIndexOf('(');
    if (portParenIdx >= 0) {
      const closeParenIdx = fullHeader.lastIndexOf(')');
      if (closeParenIdx > portParenIdx) {
        const portListSlice = fullHeader.slice(portParenIdx + 1, closeParenIdx);
        const portOffset = startIdx + portParenIdx + 1;
        const portEntries = portListSlice.split(',');
        let running = 0;
        for (const entry of portEntries) {
          const leadingWs = (entry.match(/^\s*/) || [''])[0].length;
          const eqIdx = entry.indexOf('=');
          const lhsPart = eqIdx >= 0 ? entry.slice(0, eqIdx) : entry;
          const entryTrimmed = lhsPart.trim();
          const words = entryTrimmed.split(/\s+/);
          // Check every modifier token before the final port identifier (e.g. `ouptut wire o3` or `output wrie o3`)
          if (words.length >= 2) {
            let wordCursor = leadingWs;
            for (let wi = 0; wi < words.length - 1; wi++) {
              const modWord = words[wi];
              const foundAt = entry.indexOf(modWord, wordCursor);
              const wPos = foundAt >= 0 ? foundAt : wordCursor;
              if (
                /^[a-zA-Z_]\w*$/.test(modWord) &&
                !HEADER_PORT_KEYWORDS.includes(modWord)
              ) {
                const hint = findClosest(modWord, HEADER_PORT_KEYWORDS, 2);
                if (hint) {
                  const pos = indexToLineCol(masked, portOffset + running + wPos);
                  diagnostics.push({
                    line: pos.line,
                    column: pos.col,
                    endColumn: pos.col + modWord.length,
                    severity: 'error',
                    code: 'port-keyword-typo',
                    message: `Invalid port keyword '${modWord}'. Did you mean '${hint}'?`,
                    suggestion: hint,
                  });
                }
              }
              wordCursor = wPos + modWord.length;
            }
          }
          running += entry.length + 1;
        }
      }
    }

    const endPos = indexToLineCol(masked, bodyEndIdx);
    const scope: ModuleScope = {
      name: modName,
      startLine: startPos.line,
      startCol: startPos.col,
      endLine: endPos.line,
      headerStartIdx: startIdx,
      headerEndIdx,
      bodyStartIdx: headerEndIdx,
      bodyEndIdx,
      decls: new Set(),
      inputs: new Set(),
      outputs: new Set(),
      regs: new Set(),
      wires: new Set(),
      params: new Set(),
      instances: new Set(),
    };

    // Parse parameter header #(...)
    const paramMatch = fullHeader.match(/#\s*\(([\s\S]*?)\)\s*\(/);
    if (paramMatch) {
      const pRe = /\b(?:parameter|localparam)\s+(?:integer|real|time|realtime|signed|unsigned)?\s*(?:\[[^\]]*\]\s*)?([a-zA-Z_][a-zA-Z0-9_$]*)\s*=/g;
      let pm: RegExpExecArray | null;
      while ((pm = pRe.exec(paramMatch[1])) !== null) {
        scope.decls.add(pm[1]);
        scope.params.add(pm[1]);
      }
    }

    // Parse port header (...)
    const portHdrMatch = fullHeader.match(/(?:#\s*\([\s\S]*?\)\s*)?\(([\s\S]*?)\)\s*;/);
    if (portHdrMatch && portHdrMatch.index !== undefined) {
      const portText = portHdrMatch[1];
      const portLineStart = indexToLineCol(masked, startIdx + portHdrMatch.index).line;
      const isAnsi = /\b(input|output|inout)\b/.test(portText);
      if (isAnsi) {
        let lastDir: 'input' | 'output' | 'inout' = 'input';
        let lastKind: 'wire' | 'reg' = 'wire';
        for (const rawEntry of portText.split(',')) {
          const entry = rawEntry.split('=')[0].trim();
          if (!entry) continue;
          const dm = entry.match(/\b(input|output|inout)\b/);
          if (dm) {
            lastDir = dm[1] as 'input' | 'output' | 'inout';
            lastKind = 'wire';
          }
          if (/\b(reg|logic)\b/.test(entry)) lastKind = 'reg';
          else if (/\bwire\b/.test(entry)) lastKind = 'wire';

          const cleaned = entry
            .replace(/\b(input|output|inout|wire|reg|logic|signed|unsigned)\b/g, ' ')
            .replace(/\[[^\]]*\]/g, ' ')
            .trim();
          const idMatch = cleaned.match(/^([a-zA-Z_][a-zA-Z0-9_$]*)$/);
          if (idMatch) {
            const pid = idMatch[1];
            if (scope.decls.has(pid)) {
              diagnostics.push({
                line: portLineStart,
                column: 1,
                endColumn: 1 + pid.length,
                severity: 'error',
                code: 'duplicate-port',
                message: `Duplicate port '${pid}' in module '${modName}'.`,
              });
            }
            scope.decls.add(pid);
            if (lastDir === 'input') scope.inputs.add(pid);
            if (lastDir === 'output') scope.outputs.add(pid);
            if (lastKind === 'reg') scope.regs.add(pid);
            else scope.wires.add(pid);
          }
        }
      }
    }

    // Parse body declarations
    const bodyText = masked.slice(scope.bodyStartIdx, scope.bodyEndIdx);
    const bodyStartLine = indexToLineCol(masked, scope.bodyStartIdx).line;

    // input / output / inout body declarations (non-ANSI)
    const ioDeclRe = /\b(input|output|inout)\s+(?:(wire|reg|logic)\s+)?(?:signed|unsigned)?\s*(?:\[[^\]]*\]\s*)?([^;]+);/g;
    let im: RegExpExecArray | null;
    while ((im = ioDeclRe.exec(bodyText)) !== null) {
      const dir = im[1];
      const kind = im[2];
      const lineNo = bodyStartLine + bodyText.slice(0, im.index).split('\n').length - 1;
      const sets: Array<Set<string>> = [];
      if (dir === 'input') sets.push(scope.inputs);
      if (dir === 'output') sets.push(scope.outputs);
      if (kind === 'reg' || kind === 'logic') sets.push(scope.regs);
      else sets.push(scope.wires);
      addIdentifierList(im[3], sets, lineNo, modName, scope.decls, diagnostics, false);
    }

    // wire / reg / logic / integer / genvar declarations
    const sigDeclRe = /\b(wire|reg|logic|integer|genvar)\s+(?:signed|unsigned)?\s*(?:\[[^\]]*\]\s*)?([^;]+);/g;
    let sm: RegExpExecArray | null;
    while ((sm = sigDeclRe.exec(bodyText)) !== null) {
      const kind = sm[1];
      const lineNo = bodyStartLine + bodyText.slice(0, sm.index).split('\n').length - 1;
      const sets: Array<Set<string>> =
        kind === 'reg' || kind === 'logic' ? [scope.regs] : [scope.wires];
      addIdentifierList(sm[2], sets, lineNo, modName, scope.decls, diagnostics, false);
    }

    // parameter / localparam declarations inside body
    const pBodyRe = /\b(parameter|localparam)\s+(?:integer|real|time|realtime|signed|unsigned)?\s*(?:\[[^\]]*\]\s*)?([^;]+);/g;
    let pb: RegExpExecArray | null;
    while ((pb = pBodyRe.exec(bodyText)) !== null) {
      const lineNo = bodyStartLine + bodyText.slice(0, pb.index).split('\n').length - 1;
      addIdentifierList(pb[2], [scope.params], lineNo, modName, scope.decls, diagnostics, false);
    }

    // function / task names
    const fnRe = /\b(?:function|task)\s+(?:automatic\s+)?(?:\[[^\]]*\]\s*)?(?:integer\s+|real\s+)?([a-zA-Z_][a-zA-Z0-9_$]*)/g;
    let fnm: RegExpExecArray | null;
    while ((fnm = fnRe.exec(bodyText)) !== null) {
      scope.decls.add(fnm[1]);
    }

    // module instantiation instance names (e.g. `foo #(...) u0 (...)` or `foo u0 (...)`)
    const instRe = /^\s*([a-zA-Z_][a-zA-Z0-9_$]*)\s+(?:#\s*\([\s\S]*?\)\s*)?([a-zA-Z_][a-zA-Z0-9_$]*)\s*\(/gm;
    let instM: RegExpExecArray | null;
    while ((instM = instRe.exec(bodyText)) !== null) {
      if (!VERILOG_RESERVED_KEYWORDS.has(instM[1])) {
        scope.instances.add(instM[1]);
        scope.instances.add(instM[2]);
      }
    }

    // Named generate blocks (`begin : gen_blk`)
    const labelRe = /\bbegin\s*:\s*([a-zA-Z_][a-zA-Z0-9_$]*)/g;
    let lbl: RegExpExecArray | null;
    while ((lbl = labelRe.exec(bodyText)) !== null) {
      scope.decls.add(lbl[1]);
    }

    scopes.push(scope);
  }

  // 6. Per-module semantic checks: missing semicolons, assign to input/reg, undeclared identifiers + typo hints
  for (const scope of scopes) {
    const bodyText = masked.slice(scope.bodyStartIdx, scope.bodyEndIdx);
    const bodyLines = bodyText.split('\n');
    const bodyStartLine = indexToLineCol(masked, scope.bodyStartIdx).line;

    // 6a. Check missing semicolons on single-line `assign`, `wire`, `reg`, `localparam`, `parameter` statements
    for (let li = 0; li < bodyLines.length; li++) {
      const lineText = bodyLines[li];
      const trimmed = lineText.trim();
      const lineNo = bodyStartLine + li;
      if (!trimmed || /^\s*`/.test(trimmed)) continue;

      const nextLine = (bodyLines[li + 1] || '').trim();
      const endsWithContinuation = /[,\-+*&|^~?:=(/[{]$/.test(trimmed);
      const nextStartsContinuation = /^[?+\-*&|^~:=)\]},]/.test(nextLine);
      const startsStmt = /^(assign|wire|reg|logic|integer|genvar|localparam|parameter)\b/.test(trimmed);

      if (
        startsStmt &&
        !trimmed.includes(';') &&
        !endsWithContinuation &&
        !nextStartsContinuation &&
        !/\bparameter\s/.test(trimmed.slice(0, 12)) // handled below only when `=` present
      ) {
        diagnostics.push({
          line: lineNo,
          column: Math.max(1, lineText.trimEnd().length + 1),
          endColumn: Math.max(2, lineText.trimEnd().length + 2),
          severity: 'error',
          code: 'missing-semicolon',
          message: `Missing ';' at end of '${trimmed.split(/\s+/)[0]}' statement.`,
          suggestion: ';',
        });
      }

      // Check `assign lhs = rhs;` for driving input port, driving reg, or undeclared identifiers
      const assignMatch = lineText.match(/^(\s*)assign\s+([^=;]+?)\s*=\s*([^;]+);/);
      if (assignMatch) {
        const lhsRaw = assignMatch[2].trim();
        const rhsRaw = assignMatch[3];
        const rhsOffset = assignMatch[1].length + assignMatch[0].indexOf('=') + 1;

        // Check simple LHS identifier (ignore concatenations `{a, b}` for now, handle individual ids inside `{}`)
        const lhsTargets = lhsRaw.startsWith('{') && lhsRaw.endsWith('}')
          ? lhsRaw.slice(1, -1).split(',')
          : [lhsRaw];

        for (const t of lhsTargets) {
          const idM = t.trim().match(/^([a-zA-Z_][a-zA-Z0-9_$]*)/);
          if (!idM) continue;
          const lhsId = idM[1];
          const colIdx = lineText.indexOf(lhsId, assignMatch[1].length + 6);
          const col = colIdx >= 0 ? colIdx + 1 : 1;

          if (scope.inputs.has(lhsId)) {
            diagnostics.push({
              line: lineNo,
              column: col,
              endColumn: col + lhsId.length,
              severity: 'error',
              code: 'assign-to-input',
              message: `Cannot drive input port '${lhsId}' in continuous 'assign' statement.`,
            });
          } else if (scope.regs.has(lhsId) && !scope.wires.has(lhsId)) {
            diagnostics.push({
              line: lineNo,
              column: col,
              endColumn: col + lhsId.length,
              severity: 'error',
              code: 'assign-to-reg',
              message: `Cannot drive 'reg ${lhsId}' with continuous 'assign'. Declare '${lhsId}' as 'wire' or assign inside an 'always' block.`,
            });
          } else if (!scope.decls.has(lhsId) && !macroNames.has(lhsId)) {
            const hint = findClosest(lhsId, scope.decls, 2);
            diagnostics.push({
              line: lineNo,
              column: col,
              endColumn: col + lhsId.length,
              severity: 'error',
              code: 'undeclared-signal',
              message: hint
                ? `Undeclared signal '${lhsId}'. Did you mean '${hint}'?`
                : `Undeclared signal '${lhsId}' on left-hand side of 'assign'.`,
              suggestion: hint || undefined,
            });
          }
        }

        // Check RHS identifiers in assign
        const rhsOffsetBase = lineText.indexOf('=') + 1;
        // Strip sized literals and system functions before scanning identifiers
        const cleanRhs = rhsRaw.replace(/\d*'[sS]?[bBdDhHoO][0-9a-fA-F_xzXZ?]+/g, (m) => ' '.repeat(m.length));
        const idRe = /\b([a-zA-Z_][a-zA-Z0-9_$]*)\b/g;
        let rm: RegExpExecArray | null;
        while ((rm = idRe.exec(cleanRhs)) !== null) {
          const id = rm[1];
          const prevChar = cleanRhs[rm.index - 1] || '';
          if (
            prevChar === '`' ||
            prevChar === '$' ||
            prevChar === '.' ||
            VERILOG_RESERVED_KEYWORDS.has(id) ||
            ECP5_AND_VERILOG_PRIMITIVES.has(id) ||
            scope.decls.has(id) ||
            scope.instances.has(id) ||
            declaredModuleNames.has(id) ||
            macroNames.has(id)
          ) {
            continue;
          }
          const col = rhsOffsetBase + rm.index + 1;
          // Ignore weird offset if regex matched different '='
          if (rhsOffset > 0) {
            const hint = findClosest(id, scope.decls, 2);
            diagnostics.push({
              line: lineNo,
              column: col,
              endColumn: col + id.length,
              severity: 'error',
              code: 'undeclared-signal',
              message: hint
                ? `Undeclared identifier '${id}'. Did you mean '${hint}'?`
                : `Undeclared identifier '${id}' in expression.`,
              suggestion: hint || undefined,
            });
          }
        }
      }
    }

    // 6b. Check simple procedural assignment missing semicolons & driving input ports
    const alwaysBlocks = bodyText.matchAll(/\b(?:always|always_ff|always_comb|initial)\b/g);
    if (Array.from(alwaysBlocks).length > 0) {
      for (let li = 0; li < bodyLines.length; li++) {
        const lineText = bodyLines[li];
        const trimmed = lineText.trim();
        const lineNo = bodyStartLine + li;
        if (!trimmed || /^\s*`/.test(trimmed)) continue;

        const procAssign = lineText.match(/^(\s*)([a-zA-Z_][a-zA-Z0-9_$]*)(?:\[[^\]]*\])?\s*(<=|=)(?!=)\s*([^;]+)$/);
        if (procAssign) {
          const lhsId = procAssign[2];
          if (VERILOG_RESERVED_KEYWORDS.has(lhsId)) continue;
          const nextLine = (bodyLines[li + 1] || '').trim();
          const endsWithContinuation = /[,\-+*&|^~?:=(/[{]$/.test(trimmed);
          const nextStartsContinuation = /^[?+\-*&|^~:=)\]},]/.test(nextLine);
          if (!endsWithContinuation && !nextStartsContinuation) {
            diagnostics.push({
              line: lineNo,
              column: Math.max(1, lineText.trimEnd().length + 1),
              endColumn: Math.max(2, lineText.trimEnd().length + 2),
              severity: 'error',
              code: 'missing-semicolon',
              message: `Missing ';' at end of assignment to '${lhsId}'.`,
              suggestion: ';',
            });
          }
        }
      }
    }
  }

  // 6.5. Strict structural & statement-level validation across the entire file.
  // Catches arbitrary invalid lines like `wumbo wumbo he1219849` inside modules,
  // inside procedural blocks, or outside `module ... endmodule`.
  const maskedNoAttrs = maskAttributes(masked);
  const strictLines = maskedNoAttrs.split('\n');
  const linesWithPrimaryError = new Set<number>(
    diagnostics
      .filter((d) =>
        [
          'keyword-typo',
          'keyword-case',
          'missing-module',
          'missing-module-name',
          'invalid-module-name',
          'reserved-module-name',
          'missing-header-semi',
          'unclosed-string',
          'unclosed-comment',
          'extra-endmodule',
          'missing-endmodule',
          'extra-end',
          'extra-endcase',
          'extra-endgenerate',
          'extra-endfunction',
          'extra-endtask',
          'nonblocking-in-assign',
          'empty-assign',
          'missing-semicolon',
          'trailing-comma',
          'port-keyword-typo',
          'unknown-directive',
        ].includes(d.code)
      )
      .map((d) => d.line)
  );

  const DECL_OR_ASSIGN_RE =
    /^(input|output|inout|wire|reg|logic|integer|genvar|parameter|localparam|time|real|realtime|tri|tri0|tri1|wand|wor|supply0|supply1|assign|defparam|specparam)\b/;
  const CTRL_START_RE =
    /^(always|always_ff|always_comb|always_latch|initial|generate|endgenerate|function|endfunction|task|endtask|specify|endspecify|for|while|repeat|forever|if|else|case|casex|casez|endcase|default|begin|end|disable|wait|fork|join)\b/;
  const SYS_CALL_RE = /^\$[a-zA-Z_][a-zA-Z0-9_]*\s*(?:\(|;|$)/;
  const INST_START_RE =
    /^[a-zA-Z_][a-zA-Z0-9_$]*\s*(?:#\s*\(|[a-zA-Z_][a-zA-Z0-9_$]*\s*\(|\()/;
  const TASK_CALL_RE = /^[a-zA-Z_][a-zA-Z0-9_$]*\s*\(/;
  const NAMED_BLOCK_LABEL_RE = /^[a-zA-Z_][a-zA-Z0-9_$]*\s*:\s*/;
  const MACRO_CALL_RE = /^`[a-zA-Z_][a-zA-Z0-9_]*/;

  let inModule = false;
  let inModuleHeader = false;
  let delimDepth = 0;
  let inContinuation = false;
  let continuationExpectsSemi = false;
  let procNesting = 0; // >0 inside always/initial/function/task body
  let caseNesting = 0; // >0 inside case/casex/casez
  const blockStack: Array<
    'always' | 'initial' | 'function' | 'task' | 'generate' | 'begin' | 'case' | 'specify'
  > = [];
  let pendingProcHeader = false; // true after `always @(...)` / `if (...)` / `else` / `for (...)` without `begin`
  let waitingForAlwaysEnd = false; // true for single-statement `always` body
  let waitingHeaderOwner: 'always' | 'ctrl' | null = null;
  let parenOpenedBy = 0;
  let headerModStarted = false;

  const pushSyntaxError = (lineNo: number, lineRaw: string, message: string, code = 'syntax-error') => {
    if (linesWithPrimaryError.has(lineNo)) return;
    const leadWs = (lineRaw.match(/^\s*/) || [''])[0].length;
    const trimmedLen = lineRaw.trim().length;
    if (trimmedLen === 0) return;
    diagnostics.push({
      line: lineNo,
      column: leadWs + 1,
      endColumn: leadWs + 1 + trimmedLen,
      severity: 'error',
      code,
      message,
    });
    linesWithPrimaryError.add(lineNo);
  };

  const isInsideProcedural = () =>
    procNesting > 0 ||
    waitingForAlwaysEnd ||
    pendingProcHeader ||
    blockStack.some((b) => b === 'always' || b === 'initial' || b === 'function' || b === 'task');

  const updateBlockCounters = (segment: string) => {
    // Only scan tokens when outside a statement continuation (or always for begin/end/case/function/task)
    const tokenRe =
      /\b(always_ff|always_comb|always_latch|always|initial|function|endfunction|task|endtask|generate|endgenerate|casex|casez|case|endcase|specify|endspecify|begin|end)\b/g;
    let tm: RegExpExecArray | null;
    while ((tm = tokenRe.exec(segment)) !== null) {
      const kw = tm[1];
      if (kw === 'always' || kw === 'always_ff' || kw === 'always_comb' || kw === 'always_latch' || kw === 'initial') {
        waitingHeaderOwner = 'always';
        pendingProcHeader = true;
      } else if (kw === 'function' || kw === 'task') {
        blockStack.push(kw);
        procNesting++;
      } else if (kw === 'endfunction' || kw === 'endtask') {
        for (let k = blockStack.length - 1; k >= 0; k--) {
          if (blockStack[k] === 'function' || blockStack[k] === 'task') {
            blockStack.splice(k, 1);
            procNesting = Math.max(0, procNesting - 1);
            break;
          }
        }
      } else if (kw === 'generate') {
        blockStack.push('generate');
      } else if (kw === 'endgenerate') {
        for (let k = blockStack.length - 1; k >= 0; k--) {
          if (blockStack[k] === 'generate') {
            blockStack.splice(k, 1);
            break;
          }
        }
      } else if (kw === 'case' || kw === 'casex' || kw === 'casez') {
        blockStack.push('case');
        caseNesting++;
      } else if (kw === 'endcase') {
        for (let k = blockStack.length - 1; k >= 0; k--) {
          if (blockStack[k] === 'case') {
            blockStack.splice(k, 1);
            caseNesting = Math.max(0, caseNesting - 1);
            break;
          }
        }
      } else if (kw === 'specify') {
        blockStack.push('specify');
      } else if (kw === 'endspecify') {
        for (let k = blockStack.length - 1; k >= 0; k--) {
          if (blockStack[k] === 'specify') {
            blockStack.splice(k, 1);
            break;
          }
        }
      } else if (kw === 'begin') {
        blockStack.push('begin');
        if (waitingHeaderOwner === 'always') {
          procNesting++;
          waitingHeaderOwner = null;
          pendingProcHeader = false;
        }
      } else if (kw === 'end') {
        const topIdx = blockStack.lastIndexOf('begin');
        if (topIdx >= 0) {
          blockStack.splice(topIdx, 1);
          // Decrement procNesting if there are no remaining open `begin`s above an implicit always
          if (procNesting > 0 && !blockStack.includes('function') && !blockStack.includes('task')) {
            procNesting = Math.max(0, procNesting - 1);
          }
        }
      }
    }
  };

  const validateSingleStatement = (rawStmt: string, lineNo: number, lineRaw: string): {
    opensContinuation: boolean;
    expectsSemi: boolean;
    setsPendingHeader: boolean;
    setsAlwaysBody: boolean;
  } => {
    let s = rawStmt.trim();
    const res = {
      opensContinuation: false,
      expectsSemi: false,
      setsPendingHeader: false,
      setsAlwaysBody: false,
    };

    // Iteratively peel valid prefixes (end, else, begin, labels, case items, control headers)
    for (let guard = 0; guard < 10; guard++) {
      s = s.trim();
      if (!s || s === ';') return res;

      // Macro invocation
      if (MACRO_CALL_RE.test(s)) {
        const afterMacro = s.replace(MACRO_CALL_RE, '').trim();
        if (!afterMacro || afterMacro === ';') return res;
        s = afterMacro;
        continue;
      }

      // Bare closing keywords
      if (/^(end|endcase|endgenerate|endfunction|endtask|endspecify|join)\b/.test(s)) {
        const afterEnd = s.replace(
          /^(end|endcase|endgenerate|endfunction|endtask|endspecify|join)\b(?:\s*:\s*[a-zA-Z_][a-zA-Z0-9_$]*)?/,
          ''
        );
        s = afterEnd;
        continue;
      }

      // Named `begin : label` or plain `begin`
      if (/^begin\b/.test(s)) {
        s = s.replace(/^begin\b(?:\s*:\s*[a-zA-Z_][a-zA-Z0-9_$]*)?/, '');
        continue;
      }

      // `else` or `else if (...)`
      if (/^else\b/.test(s)) {
        s = s.slice(4).trim();
        if (!s) {
          res.setsPendingHeader = true;
          return res;
        }
        continue;
      }

      // `default:` inside case
      if (/^default\b/.test(s)) {
        const afterDef = s.slice(7).trim();
        if (!afterDef || afterDef === ':') {
          res.setsPendingHeader = true;
          return res;
        }
        if (afterDef.startsWith(':')) {
          s = afterDef.slice(1).trim();
          if (!s) res.setsPendingHeader = true;
          continue;
        }
      }

      // Case item label (`2'b00: ...`, `STATE_A, STATE_B: ...`) when inside `case`
      if (caseNesting > 0 && !DECL_OR_ASSIGN_RE.test(s) && !CTRL_START_RE.test(s)) {
        const colonIdx = findTopLevelColon(s);
        if (colonIdx > 0) {
          const labelPart = s.slice(0, colonIdx).trim();
          if (/^[a-zA-Z0-9_'?{},\s[\]:+\-*$|&~^]+$/.test(labelPart) && !labelPart.includes('=')) {
            s = s.slice(colonIdx + 1).trim();
            if (!s) {
              res.setsPendingHeader = true;
              return res;
            }
            continue;
          }
        }
      }

      // Named block label before keyword (e.g. `gen_lane : for (...)`)
      if (NAMED_BLOCK_LABEL_RE.test(s) && !DECL_OR_ASSIGN_RE.test(s)) {
        const colonIdx = s.indexOf(':');
        const afterColon = s.slice(colonIdx + 1).trim();
        if (/^(begin|for|if|always|generate|case)\b/.test(afterColon)) {
          s = afterColon;
          continue;
        }
      }

      // `always` / `always_ff` / `always_comb` / `always_latch` / `initial`
      if (/^(always_ff|always_comb|always_latch|always|initial)\b/.test(s)) {
        const kw = s.match(/^(always_ff|always_comb|always_latch|always|initial)\b/)![1];
        s = s.slice(kw.length).trim();
        if (s.startsWith('@')) {
          s = s.slice(1).trim();
          if (s.startsWith('*')) {
            s = s.slice(1).trim();
          } else {
            const p = stripLeadingBalancedParens(s);
            if (!p) {
              pushSyntaxError(lineNo, lineRaw, `Malformed sensitivity list after '${kw} @'.`);
              return res;
            }
            if (!p.balanced) {
              res.opensContinuation = true;
              return res;
            }
            s = p.rest.trim();
          }
        }
        if (!s) {
          res.setsAlwaysBody = true;
          res.setsPendingHeader = true;
          return res;
        }
        res.setsAlwaysBody = true;
        continue;
      }

      // Standalone event control `@(posedge clk)` / `@*`
      if (s.startsWith('@')) {
        const afterAt = s.slice(1).trim();
        if (afterAt.startsWith('*')) {
          s = afterAt.slice(1).trim();
          continue;
        }
        const p = stripLeadingBalancedParens(afterAt);
        if (p) {
          if (!p.balanced) {
            res.opensContinuation = true;
            return res;
          }
          s = p.rest.trim();
          continue;
        }
      }

      // `if (...)`, `for (...)`, `while (...)`, `repeat (...)`, `case/casex/casez (...)`, `wait (...)`
      if (/^(if|for|while|repeat|casex|casez|case|wait)\b/.test(s)) {
        const kw = s.match(/^(if|for|while|repeat|casex|casez|case|wait)\b/)![1];
        const afterKw = s.slice(kw.length).trim();
        const p = stripLeadingBalancedParens(afterKw);
        if (!p) {
          pushSyntaxError(lineNo, lineRaw, `Expected '(' after '${kw}'.`);
          return res;
        }
        if (!p.balanced) {
          res.opensContinuation = true;
          return res;
        }
        s = p.rest.trim();
        if (!s) {
          res.setsPendingHeader = true;
          return res;
        }
        continue;
      }

      // `forever`, `generate`, `specify`, `fork`, `function`, `task`, `disable`
      if (/^(forever|generate|specify|fork|function|task)\b/.test(s)) {
        return res;
      }
      if (/^disable\s+[a-zA-Z_][a-zA-Z0-9_$]*\s*;?/.test(s)) {
        return res;
      }

      // Declaration / `assign` / `defparam` / `specparam`
      if (DECL_OR_ASSIGN_RE.test(s)) {
        if (!s.includes(';')) {
          if (hasUnbalancedOpenDelim(s) || /[,\-+*&|^~?:=(/[{]$/.test(s)) {
            res.opensContinuation = true;
            res.expectsSemi = true;
          }
        }
        return res;
      }

      // System call (`$display(...)`, `$finish;`)
      if (SYS_CALL_RE.test(s)) {
        if (!s.includes(';') && hasUnbalancedOpenDelim(s)) {
          res.opensContinuation = true;
          res.expectsSemi = true;
        }
        return res;
      }

      // Module / gate / primitive instantiation (requires `#(` or `(`)
      if (!isInsideProcedural() && INST_START_RE.test(s)) {
        if (!s.includes(';')) {
          if (hasUnbalancedOpenDelim(s) || /[,\(]$/.test(s)) {
            res.opensContinuation = true;
            res.expectsSemi = true;
          } else {
            pushSyntaxError(
              lineNo,
              lineRaw,
              `Missing ';' at end of module instantiation.`,
              'missing-semicolon'
            );
          }
        }
        return res;
      }

      // Procedural assignment (`lhs = rhs;` or `lhs <= rhs;`)
      if (matchesProcAssign(s)) {
        if (!isInsideProcedural() && !res.setsAlwaysBody && !res.setsPendingHeader) {
          const idM = s.match(/^([a-zA-Z_][a-zA-Z0-9_$]*)/);
          const idName = idM ? idM[1] : 'signal';
          pushSyntaxError(
            lineNo,
            lineRaw,
            `Invalid assignment to '${idName}' outside 'always' or 'initial' block. Use 'assign ${idName} = ...;' for continuous assignment.`,
            'procedural-in-module'
          );
          return res;
        }
        if (!s.includes(';') && (hasUnbalancedOpenDelim(s) || /[,\-+*&|^~?:=(/[{]$/.test(s))) {
          res.opensContinuation = true;
          res.expectsSemi = true;
        }
        return res;
      }

      // Task call inside procedural block (`my_task(a, b);`)
      if (isInsideProcedural() && TASK_CALL_RE.test(s)) {
        if (!s.includes(';') && hasUnbalancedOpenDelim(s)) {
          res.opensContinuation = true;
          res.expectsSemi = true;
        }
        return res;
      }

      // Inside `specify` block, allow timing path specs (`(a => b) = 1;`)
      if (blockStack.includes('specify')) {
        return res;
      }

      // Anything else is NOT a valid Verilog-2001 statement!
      const snippet = s.length > 36 ? `${s.slice(0, 36)}…` : s;
      pushSyntaxError(
        lineNo,
        lineRaw,
        `Unexpected syntax '${snippet}' — not a valid Verilog-2001 statement.`
      );
      return res;
    }

    return res;
  };

  for (let i = 0; i < strictLines.length; i++) {
    const lineRaw = strictLines[i];
    const trimmed = lineRaw.trim();
    const lineNo = i + 1;
    if (!trimmed) continue;

    // Preprocessor directive lines are always structurally allowed
    if (/^`/.test(trimmed)) continue;

    // Track entering/exiting module header
    if (!inModule && !inModuleHeader) {
      if (/^\bmodule\b/.test(trimmed)) {
        inModuleHeader = true;
        headerModStarted = true;
        delimDepth += deltaDelimDepth(trimmed);
        if (delimDepth <= 0 && trimmed.includes(';')) {
          inModuleHeader = false;
          inModule = true;
          delimDepth = 0;
        }
        continue;
      }
      // Check if line belongs to a misspelled `moduel` header (already flagged by keyword-typo)
      if (linesWithPrimaryError.has(lineNo) || (!headerModStarted && moduleMatches.length === 0)) {
        // Still allow missing-module/keyword-typo without noisy duplicate errors on a headerless snippet
        continue;
      }
      const snippet = trimmed.length > 36 ? `${trimmed.slice(0, 36)}…` : trimmed;
      pushSyntaxError(
        lineNo,
        lineRaw,
        `Unexpected text '${snippet}' outside module declaration.`
      );
      continue;
    }

    if (inModuleHeader) {
      delimDepth += deltaDelimDepth(trimmed);
      if (delimDepth <= 0 && trimmed.includes(';')) {
        inModuleHeader = false;
        inModule = true;
        delimDepth = 0;
      }
      continue;
    }

    // Inside module body
    if (/^\bendmodule\b/.test(trimmed)) {
      const trailingAfterEnd = trimmed.replace(/^endmodule\b/, '').trim();
      if (trailingAfterEnd) {
        pushSyntaxError(
          lineNo,
          lineRaw,
          `Unexpected text '${trailingAfterEnd}' after 'endmodule'.`
        );
      }
      inModule = false;
      inContinuation = false;
      continuationExpectsSemi = false;
      delimDepth = 0;
      blockStack.length = 0;
      procNesting = 0;
      caseNesting = 0;
      pendingProcHeader = false;
      waitingForAlwaysEnd = false;
      waitingHeaderOwner = null;
      parenOpenedBy = 0;
      continue;
    }

    // Handle multi-line statement / instantiation continuations
    if (delimDepth > 0 || inContinuation) {
      const prevDepth = delimDepth;
      delimDepth += deltaDelimDepth(trimmed);
      if (delimDepth < 0) delimDepth = 0;

      // For multi-line `if (...)` / `always @(...)` header, once parens balance, validate trailing statement
      if (prevDepth > 0 && delimDepth === 0 && parenOpenedBy === 1) {
        parenOpenedBy = 0;
        const closeIdx = trimmed.lastIndexOf(')');
        const afterParen = closeIdx >= 0 ? trimmed.slice(closeIdx + 1).trim() : '';
        if (continuationExpectsSemi) {
          if (trimmed.includes(';')) {
            inContinuation = false;
            continuationExpectsSemi = false;
          } else if (afterParen && !/[,\-+*&|^~?:=(/[{]$/.test(trimmed)) {
            const nextTrim = (strictLines[i + 1] || '').trim();
            if (!nextTrim.startsWith(';') && !/^[?+\-*&|^~:=)\]},]/.test(nextTrim)) {
              // Still allow instantiation `EHXPLLL #(...) pll_inst (` continuing onto next paren group
              if (!/\($/.test(afterParen) && !/^[a-zA-Z_][a-zA-Z0-9_$]*\s*\(/.test(afterParen)) {
                inContinuation = false;
                continuationExpectsSemi = false;
              }
            }
          }
        } else {
          inContinuation = false;
          if (afterParen) {
            updateBlockCounters(afterParen);
            const r = validateSingleStatement(afterParen, lineNo, lineRaw);
            if (r.opensContinuation) {
              inContinuation = true;
              continuationExpectsSemi = r.expectsSemi;
              if (delimDepth > 0) parenOpenedBy = 1;
            }
            if (r.setsAlwaysBody) waitingForAlwaysEnd = true;
            if (r.setsPendingHeader) pendingProcHeader = true;
          } else {
            pendingProcHeader = true;
          }
        }
        continue;
      }

      if (trimmed.includes(';')) {
        if (delimDepth === 0) {
          inContinuation = false;
          continuationExpectsSemi = false;
          parenOpenedBy = 0;
        }
      } else if (delimDepth === 0 && !continuationExpectsSemi) {
        inContinuation = false;
        parenOpenedBy = 0;
      }
      continue;
    }

    // Fresh statement at module or procedural scope
    const outcome = validateSingleStatement(trimmed, lineNo, lineRaw);
    updateBlockCounters(trimmed);

    const delta = deltaDelimDepth(trimmed);
    if (outcome.opensContinuation || delta > 0) {
      delimDepth = Math.max(0, delimDepth + delta);
      inContinuation = true;
      continuationExpectsSemi = outcome.expectsSemi;
      parenOpenedBy = delimDepth > 0 ? 1 : 0;
    } else {
      if (outcome.setsAlwaysBody) {
        waitingForAlwaysEnd = true;
      } else if (waitingForAlwaysEnd && !outcome.setsPendingHeader && !blockStack.includes('begin')) {
        waitingForAlwaysEnd = false;
      }
      pendingProcHeader = outcome.setsPendingHeader;
    }
  }

  // 7. Warn about unmapped iCE40-only primitives (e.g. SB_IO, SB_GB)
  const unmapped = detectUnmappedIce40Primitives(source);
  for (const prim of unmapped) {
    let foundLine = 1;
    let foundCol = 1;
    const primRe = new RegExp(`\\b${prim}\\b`);
    for (let i = 0; i < lines.length; i++) {
      const m = primRe.exec(lines[i]);
      if (m) {
        foundLine = i + 1;
        foundCol = m.index + 1;
        break;
      }
    }
    diagnostics.push({
      line: foundLine,
      column: foundCol,
      endColumn: foundCol + prim.length,
      severity: 'warning',
      code: 'unmapped-ice40-primitive',
      message: `iCE40 primitive '${prim}' is not supported natively on Lattice ECP5 (Yosys synth_ecp5).`,
    });
  }

  // Deduplicate & sort by (line, column, severity)
  const seen = new Set<string>();
  const unique = diagnostics.filter((d) => {
    const key = `${d.line}:${d.column}:${d.code}:${d.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  unique.sort((a, b) => {
    if (a.line !== b.line) return a.line - b.line;
    if (a.column !== b.column) return a.column - b.column;
    return a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1;
  });

  return unique;
}
