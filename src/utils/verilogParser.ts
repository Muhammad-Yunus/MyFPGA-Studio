import { IpParameter, IpPort, PortDirection, PortSignalType, TimingPath } from '../types/fpga';

export interface ParsedVerilogModule {
  moduleName: string | null;
  parameters: IpParameter[];
  ports: IpPort[];
  errors: string[];
  warnings: string[];
}

export function stripVerilogComments(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ');
}

function splitTopLevelCommas(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inQuote = false;
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' && text[i - 1] !== '\\') {
      inQuote = !inQuote;
    } else if (!inQuote) {
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
      else if (ch === ',' && depth === 0) {
        if (cur.trim()) parts.push(cur.trim());
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function evalRangeWidth(rangeExpr: string, paramNumMap: Record<string, number>): number {
  const clean = rangeExpr.replace(/[\[\]\s]/g, '');
  const colonIdx = clean.indexOf(':');
  if (colonIdx === -1) return 1;
  const msbStr = clean.slice(0, colonIdx);
  const lsbStr = clean.slice(colonIdx + 1);

  const evalSimple = (expr: string): number | null => {
    if (/^\d+$/.test(expr)) return Number(expr);
    // Replace parameter names with known numeric defaults
    let substituted = expr;
    for (const [k, v] of Object.entries(paramNumMap)) {
      substituted = substituted.replace(new RegExp(`\\b${k}\\b`, 'g'), String(v));
    }
    // Safe integer arithmetic evaluator (+, -, *, /, parentheses)
    if (/^[0-9+\-*/()\s]+$/.test(substituted)) {
      try {
        const res = Function(`"use strict"; return (${substituted});`)();
        if (typeof res === 'number' && Number.isFinite(res)) return Math.trunc(res);
      } catch {
        return null;
      }
    }
    return null;
  };

  const msb = evalSimple(msbStr);
  const lsb = evalSimple(lsbStr);
  if (msb !== null && lsb !== null) {
    return Math.max(1, Math.abs(msb - lsb) + 1);
  }
  return 1;
}

function inferPortSignalType(name: string, width: number): PortSignalType {
  const lower = name.toLowerCase();
  if (/^(clk|pclk|clki|clkop|clkos|wr_clk|rd_clk|sclk|mdc)/.test(lower) || lower.endsWith('_clk')) {
    return 'clock';
  }
  if (/^(rst|reset)/.test(lower) || lower.endsWith('_rst') || lower.endsWith('_rst_n')) {
    return 'reset';
  }
  if (lower.includes('hub75')) return 'hub75';
  if (lower.includes('tmds')) return 'tmds';
  if (lower.includes('rmii')) return 'rmii';
  if (lower.includes('wb_') || lower.startsWith('m_adr') || lower.startsWith('m_dat')) return 'wishbone';
  if (lower.includes('axi')) return 'axi';
  return width > 1 ? 'bus' : 'bit';
}

function parseParameterClause(paramSection: string): IpParameter[] {
  const params: IpParameter[] = [];
  const entries = splitTopLevelCommas(paramSection);
  for (const entry of entries) {
    const m = entry.match(
      /^(?:parameter|localparam)\s+(?:(integer|real|time|realtime|signed|unsigned)\s+)?(?:\[[^\]]+\]\s*)?([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+)$/i
    );
    if (!m) continue;
    const declType = (m[1] || '').toLowerCase();
    const name = m[2];
    const rawVal = m[3].trim();

    let type: IpParameter['type'] = 'number';
    let defaultValue: string | number | boolean = rawVal;

    if (rawVal.startsWith('"') && rawVal.endsWith('"')) {
      const inner = rawVal.slice(1, -1);
      type = name.toUpperCase().includes('FILE') ? 'memfile' : 'string';
      defaultValue = inner;
    } else if (/^\d+$/.test(rawVal)) {
      type = 'number';
      defaultValue = Number(rawVal);
    } else if (/^1'b[01]$/.test(rawVal) || (/\[0:0\]/.test(entry) && (rawVal === '0' || rawVal === '1'))) {
      type = 'boolean';
      defaultValue = rawVal.endsWith('1');
    } else if (declType === 'integer' && !Number.isNaN(Number(rawVal))) {
      type = 'number';
      defaultValue = Number(rawVal);
    } else {
      type = 'string';
      defaultValue = rawVal;
    }

    params.push({
      name,
      type,
      defaultValue,
      description: `Verilog parameter ${name}`,
    });
  }
  return params;
}

export function parseVerilogModule(code: string): ParsedVerilogModule {
  const errors: string[] = [];
  const warnings: string[] = [];
  const stripped = stripVerilogComments(code);

  // Extract module header: module <name> [#(...)] (<ports>);
  const headerMatch = stripped.match(
    /\bmodule\s+([a-zA-Z_][a-zA-Z0-9_$]*)\s*(?:#\s*\(([\s\S]*?)\)\s*)?\(([\s\S]*?)\)\s*;/
  );

  if (!headerMatch) {
    const anyModule = stripped.match(/\bmodule\s+([a-zA-Z0-9_$]+)/);
    if (!anyModule) {
      errors.push('Missing valid Verilog module declaration: module <name> (...);');
      return { moduleName: null, parameters: [], ports: [], errors, warnings };
    }
    if (/^[0-9]/.test(anyModule[1])) {
      errors.push(`Invalid Verilog identifier '${anyModule[1]}': module names cannot start with a digit.`);
    } else {
      errors.push('Malformed module port list header — expected terminating ");".');
    }
    return { moduleName: anyModule[1], parameters: [], ports: [], errors, warnings };
  }

  const moduleName = headerMatch[1];
  const paramHeader = headerMatch[2] || '';
  const portHeader = headerMatch[3] || '';

  if (!/\bendmodule\b/.test(stripped)) {
    errors.push(`Module '${moduleName}' is missing closing 'endmodule' keyword.`);
  }

  // Check balanced begin/end blocks
  const beginCount = (stripped.match(/\bbegin\b/g) || []).length;
  const endCount = (stripped.match(/\bend\b/g) || []).length;
  if (beginCount !== endCount) {
    errors.push(`Unbalanced begin/end blocks (${beginCount} 'begin' vs ${endCount} 'end').`);
  }

  // Parse parameters from header AND body
  const parameters = parseParameterClause(paramHeader);
  const bodyAfterHeader = stripped.slice((headerMatch.index ?? 0) + headerMatch[0].length);
  const bodyParamMatches = bodyAfterHeader.matchAll(/\bparameter\s+[^;]+;/g);
  for (const bm of bodyParamMatches) {
    const parsedBodyParams = parseParameterClause(bm[0].replace(/;$/, ''));
    for (const p of parsedBodyParams) {
      if (!parameters.some((x) => x.name === p.name)) parameters.push(p);
    }
  }

  const paramNumMap: Record<string, number> = {};
  for (const p of parameters) {
    if (typeof p.defaultValue === 'number') {
      paramNumMap[p.name] = p.defaultValue;
    }
  }

  // Parse ANSI or non-ANSI port declarations inside module (...)
  const ports: IpPort[] = [];
  const portEntries = splitTopLevelCommas(portHeader);
  const isAnsiHeader = /\b(input|output|inout)\b/.test(stripVerilogComments(portHeader));
  let lastDir: PortDirection = 'input';
  let lastWidth = 1;

  for (const entry of portEntries) {
    if (!isAnsiHeader) {
      const bare = entry.trim();
      if (/^[a-zA-Z_][a-zA-Z0-9_$]*$/.test(bare)) {
        const bodyDecl = bodyAfterHeader.match(
          new RegExp(
            `\\b(input|output|inout)\\s+(?:wire|reg|logic)?\\s*(?:signed|unsigned)?\\s*(\\[[^\\]]+\\])?\\s*[^;]*\\b${bare}\\b[^;]*;`
          )
        );
        const dir = (bodyDecl?.[1] as PortDirection) || 'input';
        const width = bodyDecl?.[2] ? evalRangeWidth(bodyDecl[2], paramNumMap) : 1;
        ports.push({
          id: bare,
          name: width > 1 ? `${bare}[${width - 1}:0]` : bare,
          direction: dir,
          width,
          type: inferPortSignalType(bare, width),
        });
      }
      continue;
    }

    const ansiMatch = entry.match(
      /^(input|output|inout)?\s*(?:wire|reg|logic)?\s*(?:signed|unsigned)?\s*(\[[^\]]+\])?\s*([a-zA-Z_][a-zA-Z0-9_$]*)(?:\s*=.*)?$/
    );
    if (!ansiMatch) continue;

    const explicitDir = ansiMatch[1] as PortDirection | undefined;
    const explicitRange = ansiMatch[2];
    const portId = ansiMatch[3];

    if (explicitDir) {
      lastDir = explicitDir;
      lastWidth = explicitRange ? evalRangeWidth(explicitRange, paramNumMap) : 1;
    } else if (explicitRange) {
      lastWidth = evalRangeWidth(explicitRange, paramNumMap);
    }

    ports.push({
      id: portId,
      name: lastWidth > 1 ? `${portId}[${lastWidth - 1}:0]` : portId,
      direction: lastDir,
      width: lastWidth,
      type: inferPortSignalType(portId, lastWidth),
    });
  }

  if (ports.length === 0) {
    warnings.push(`Module '${moduleName}' has no external ports.`);
  }

  return { moduleName, parameters, ports, errors, warnings };
}

export const VERILOG_RESERVED_KEYWORDS = new Set([
  'always', 'and', 'assign', 'automatic', 'begin', 'buf', 'bufif0', 'bufif1',
  'case', 'casex', 'casez', 'cell', 'cmos', 'config', 'deassign', 'default',
  'defparam', 'design', 'disable', 'edge', 'else', 'end', 'endcase', 'endconfig',
  'endfunction', 'endgenerate', 'endmodule', 'endprimitive', 'endspecify',
  'endtable', 'endtask', 'event', 'for', 'force', 'forever', 'fork', 'function',
  'generate', 'genvar', 'highz0', 'highz1', 'if', 'ifnone', 'incdir', 'include',
  'initial', 'inout', 'input', 'instance', 'integer', 'join', 'large', 'liblist',
  'library', 'localparam', 'logic', 'macromodule', 'medium', 'module', 'nand',
  'negedge', 'nmos', 'nor', 'noshowcancelled', 'not', 'notif0', 'notif1', 'or',
  'output', 'parameter', 'pmos', 'posedge', 'primitive', 'pull0', 'pull1',
  'pulldown', 'pullup', 'pulsestyle_onevent', 'pulsestyle_ondetect', 'rcmos',
  'real', 'realtime', 'reg', 'release', 'repeat', 'rnmos', 'rpmos', 'rtran',
  'rtranif0', 'rtranif1', 'scalared', 'showcancelled', 'signed', 'small',
  'specify', 'specparam', 'strong0', 'strong1', 'supply0', 'supply1', 'table',
  'task', 'time', 'tran', 'tranif0', 'tranif1', 'tri', 'tri0', 'tri1', 'triand',
  'trior', 'trireg', 'unsigned', 'use', 'uwire', 'vectored', 'wait', 'wand',
  'weak0', 'weak1', 'while', 'wire', 'wor', 'xnor', 'xor',
]);

export function sanitizeVerilogZeroWidthLiterals(code: string): string {
  return code.replace(/(?<![0-9a-zA-Z_])0'([bdhoBDHO][0-9a-fA-F_xXzZ]+)/g, "1'$1");
}

export function sanitizeVerilogIdentifier(raw: string, fallback = 'blk'): string {
  let clean = raw.replace(/[^a-zA-Z0-9_]/g, '_');
  if (!clean || /^[0-9]/.test(clean) || VERILOG_RESERVED_KEYWORDS.has(clean.toLowerCase())) {
    clean = `${fallback}_${clean}`;
  }
  return clean;
}

export function rewriteVerilogModuleName(code: string, newModuleName: string): string {
  const sanitizedCode = sanitizeVerilogZeroWidthLiterals(code);
  return sanitizedCode.replace(
    /(\bmodule\s+)([a-zA-Z_][a-zA-Z0-9_$]*)/,
    `$1${sanitizeVerilogIdentifier(newModuleName, 'mod')}`
  );
}

export function sanitizeVerilogModuleSource(code: string, fallback = 'ip'): string {
  const cleanLiterals = sanitizeVerilogZeroWidthLiterals(code);
  const m = cleanLiterals.match(/\bmodule\s+([a-zA-Z_][a-zA-Z0-9_$]*)/);
  if (m && VERILOG_RESERVED_KEYWORDS.has(m[1].toLowerCase())) {
    return rewriteVerilogModuleName(cleanLiterals, sanitizeVerilogIdentifier(m[1], fallback));
  }
  return cleanLiterals;
}

const VERILOG_LITERAL_RE = /^(?:\d+'\s*[bBdDhHoO][0-9a-fA-F_xXzZ]+|'[01xXzZ])$/;

export function formatVerilogParamLiteral(
  value: string | number | boolean,
  paramDef?: Pick<IpParameter, 'type'>
): string {
  if (typeof value === 'boolean') {
    return value ? "1'b1" : "1'b0";
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '0';
  }
  const trimmed = value.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed;
  }
  if (VERILOG_LITERAL_RE.test(trimmed)) {
    return trimmed;
  }
  if (paramDef?.type === 'number' && /^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    return trimmed;
  }
  if (paramDef?.type === 'string' || paramDef?.type === 'memfile') {
    return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    return trimmed;
  }
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * Rewrites matching Verilog-2001 `parameter ... NAME = <default>` expressions
 * in-place (header or body) while preserving comments, whitespace, and valid syntax.
 */
export function applyParameterValuesToVerilog(
  source: string,
  parameterValues: Record<string, string | number | boolean | undefined> | undefined,
  paramDefs?: IpParameter[]
): string {
  if (!source || !parameterValues || Object.keys(parameterValues).length === 0) {
    return source;
  }
  const defByName = new Map<string, IpParameter>();
  for (const d of paramDefs || []) {
    defByName.set(d.name, d);
  }

  const out: string[] = [];
  let i = 0;
  const len = source.length;
  const paramDeclRe =
    /^parameter\s+(?:(?:integer|real|time|realtime|signed|unsigned)\s+)?(?:\[[^\]]+\]\s*)?([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*/;

  while (i < len) {
    // Preserve line comments verbatim
    if (source[i] === '/' && source[i + 1] === '/') {
      const nl = source.indexOf('\n', i);
      const end = nl === -1 ? len : nl;
      out.push(source.slice(i, end));
      i = end;
      continue;
    }
    // Preserve block comments verbatim
    if (source[i] === '/' && source[i + 1] === '*') {
      const close = source.indexOf('*/', i + 2);
      const end = close === -1 ? len : close + 2;
      out.push(source.slice(i, end));
      i = end;
      continue;
    }
    // Preserve string literals verbatim
    if (source[i] === '"') {
      let j = i + 1;
      while (j < len && (source[j] !== '"' || source[j - 1] === '\\')) j++;
      const end = Math.min(len, j + 1);
      out.push(source.slice(i, end));
      i = end;
      continue;
    }

    // Check for `parameter` keyword at a word boundary
    if (
      source[i] === 'p' &&
      (i === 0 || !/[a-zA-Z0-9_$]/.test(source[i - 1])) &&
      source.startsWith('parameter', i) &&
      (i + 9 >= len || !/[a-zA-Z0-9_$]/.test(source[i + 9]))
    ) {
      const m = paramDeclRe.exec(source.slice(i));
      if (m) {
        const paramName = m[1];
        const prefixLen = m[0].length;
        const valStart = i + prefixLen;

        // Scan RHS until top-level ',', ')', ';', or comment start
        let j = valStart;
        let depth = 0;
        let inQuote = false;
        while (j < len) {
          const ch = source[j];
          if (inQuote) {
            if (ch === '"' && source[j - 1] !== '\\') inQuote = false;
            j++;
            continue;
          }
          if (ch === '"') {
            inQuote = true;
            j++;
            continue;
          }
          if (ch === '/' && (source[j + 1] === '/' || source[j + 1] === '*')) {
            break;
          }
          if (ch === '(' || ch === '[' || ch === '{') {
            depth++;
          } else if (ch === ')' || ch === ']' || ch === '}') {
            if (depth === 0) break;
            depth--;
          } else if ((ch === ',' || ch === ';') && depth === 0) {
            break;
          }
          j++;
        }

        const rawRhs = source.slice(valStart, j);
        const trailingWsMatch = rawRhs.match(/\s*$/);
        const trailingWs = trailingWsMatch ? trailingWsMatch[0] : '';
        const rhsCore = rawRhs.slice(0, rawRhs.length - trailingWs.length);

        const nextVal = parameterValues[paramName];
        if (nextVal !== undefined && nextVal !== null && !(typeof nextVal === 'number' && !Number.isFinite(nextVal))) {
          const formatted = formatVerilogParamLiteral(nextVal, defByName.get(paramName));
          // Preserve quotes/format if current RHS is unchanged semantically
          out.push(source.slice(i, valStart), formatted || rhsCore, trailingWs);
        } else {
          out.push(source.slice(i, j));
        }
        i = j;
        continue;
      }
    }

    out.push(source[i]);
    i++;
  }

  return out.join('');
}

/**
 * Extracts live parameter values edited directly in Verilog source so the
 * Inspector inputs and `top.v` `#(.PARAM(...))` instantiation stay synchronized.
 */
export function extractParameterValuesFromVerilog(
  source: string,
  paramDefs: IpParameter[]
): Record<string, string | number | boolean> {
  if (!source || !paramDefs.length) return {};
  const parsed = parseVerilogModule(source);
  const parsedMap = new Map(parsed.parameters.map((p) => [p.name, p.defaultValue]));
  const updates: Record<string, string | number | boolean> = {};

  for (const def of paramDefs) {
    if (!parsedMap.has(def.name)) continue;
    const raw = parsedMap.get(def.name)!;
    if (def.type === 'number') {
      const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
      if (Number.isFinite(n)) updates[def.name] = n;
    } else if (def.type === 'boolean') {
      if (typeof raw === 'boolean') {
        updates[def.name] = raw;
      } else {
        const s = String(raw).trim().toLowerCase();
        if (s === '1' || s === "1'b1" || s === 'true') updates[def.name] = true;
        else if (s === '0' || s === "1'b0" || s === 'false') updates[def.name] = false;
      }
    } else {
      updates[def.name] = String(raw);
    }
  }
  return updates;
}

const ICE40_PRIMITIVE_NAMES = [
  'SB_IO',
  'SB_GB',
  'SB_GB_IO',
  'SB_PLL40_CORE',
  'SB_PLL40_PAD',
  'SB_PLL40_2_PAD',
  'SB_PLL40_2F_CORE',
  'SB_PLL40_2F_PAD',
  'SB_HFOSC',
  'SB_LFOSC',
  'SB_RGBA_DRV',
  'SB_LED_DRV_CUR',
  'SB_RAM40_4K',
  'SB_RAM40_4KNR',
  'SB_RAM40_4KNW',
  'SB_RAM40_4KNRNW',
  'SB_SPRAM256KA',
  'SB_MAC16',
  'SB_WARMBOOT',
] as const;

const ICE40_MACRO_RE = /\b(?:__ICESTORM__|ICE40|ICE40HX|ICE40LP|ICE40UP|SYNTH_ICE40)\b/;

function skipVerilogTrivia(src: string, pos: number): number {
  let i = pos;
  while (i < src.length) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
    } else if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i + 2);
      i = nl === -1 ? src.length : nl + 1;
    } else if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? src.length : end + 2;
    } else {
      break;
    }
  }
  return i;
}

function findMatchingParen(src: string, openIdx: number): number {
  let depth = 0;
  let i = openIdx;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i + 2);
      i = nl === -1 ? src.length : nl + 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? src.length : end + 2;
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < src.length && src[i] !== '"') {
        if (src[i] === '\\') i++;
        i++;
      }
      i++;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function parseNamedConnections(inner: string): Record<string, string> {
  const map: Record<string, string> = {};
  const cleaned = stripVerilogComments(inner);
  const entries = splitTopLevelCommas(cleaned);
  for (const entry of entries) {
    const m = entry.match(/^\.\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([\s\S]*)\)\s*$/);
    if (m) {
      map[m[1]] = m[2].trim();
    }
  }
  return map;
}

function isConstZeroVerilogExpr(expr: string | undefined): boolean {
  if (!expr) return false;
  const compact = expr.replace(/[\s_]/g, '').toLowerCase();
  return /^(?:0|\d+'[bdho]0+)$/.test(compact);
}

function isConstOneVerilogExpr(expr: string | undefined): boolean {
  if (!expr) return false;
  const compact = expr.replace(/[\s_]/g, '').toLowerCase();
  return /^(?:1|\d+'b0*1|\d+'d1|\d+'h0*1|\d+'o0*1)$/.test(compact);
}

function isIdentChar(ch: string | undefined): boolean {
  return Boolean(ch && /[a-zA-Z0-9_$]/.test(ch));
}

function rewriteRealCeilLocalparam(src: string): { code: string; converted: boolean } {
  let converted = false;
  const re = /\blocalparam\s+(?:integer\s+)?([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*\$ceil\s*\(\s*1\.0e-3\s*\*\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\*\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\)\s*;/g;
  const code = src.replace(re, (_m, name: string, fVar: string, msVar: string) => {
    converted = true;
    return `localparam integer ${name} = ((${fVar} / 1000) * ${msVar}) + ((((${fVar} % 1000) * ${msVar}) + 999) / 1000);`;
  });
  return { code, converted };
}

/**
 * Translates unguarded iCE40-only primitives (`SB_IO`, `SB_GB`) into ECP5-synthesizable
 * Verilog-2001 RTL and converts `$ceil(1.0e-3 * F * MS)` localparams to exact integer
 * math to eliminate Yosys real-to-binary warnings.
 *
 * Preserves `SB_IO` branches wrapped inside `` `ifdef __ICESTORM__ `` / `` `ifdef ICE40 ``
 * where cross-architecture blocks already supply an ECP5 `` `else `` branch.
 */
export function translateIce40PrimitivesForEcp5(source: string): {
  code: string;
  conversions: string[];
} {
  if (!source) return { code: source, conversions: [] };
  const conversions: string[] = [];

  let work = source;
  const ceilRes = rewriteRealCeilLocalparam(work);
  if (ceilRes.converted) {
    work = ceilRes.code;
    conversions.push('Rewrote $ceil(1.0e-3 * F * MS) to exact integer arithmetic');
  }

  if (!/\b(?:SB_IO|SB_GB)\b/.test(work)) {
    return { code: work, conversions };
  }

  const out: string[] = [];
  const ifdefStack: Array<{ ice40Only: boolean; inElse: boolean }> = [];
  const isInsideIce40Guard = () => ifdefStack.some((f) => f.ice40Only && !f.inElse);

  let i = 0;
  while (i < work.length) {
    // Copy line comments untouched
    if (work[i] === '/' && work[i + 1] === '/') {
      const nl = work.indexOf('\n', i + 2);
      const end = nl === -1 ? work.length : nl + 1;
      out.push(work.slice(i, end));
      i = end;
      continue;
    }
    // Copy block comments untouched
    if (work[i] === '/' && work[i + 1] === '*') {
      const endIdx = work.indexOf('*/', i + 2);
      const end = endIdx === -1 ? work.length : endIdx + 2;
      out.push(work.slice(i, end));
      i = end;
      continue;
    }
    // Copy string literals untouched
    if (work[i] === '"') {
      const start = i;
      i++;
      while (i < work.length && work[i] !== '"') {
        if (work[i] === '\\') i++;
        i++;
      }
      if (i < work.length) i++;
      out.push(work.slice(start, i));
      continue;
    }
    // Track preprocessor conditionals
    if (work[i] === '`') {
      const rest = work.slice(i);
      const dirMatch = rest.match(/^`(ifdef|ifndef|elsif|else|endif)\b([^\n]*)/);
      if (dirMatch) {
        const kw = dirMatch[1];
        const arg = dirMatch[2] || '';
        if (kw === 'ifdef') {
          ifdefStack.push({ ice40Only: ICE40_MACRO_RE.test(arg), inElse: false });
        } else if (kw === 'ifndef') {
          ifdefStack.push({ ice40Only: false, inElse: false });
        } else if (kw === 'else' && ifdefStack.length > 0) {
          ifdefStack[ifdefStack.length - 1].inElse = true;
        } else if (kw === 'elsif' && ifdefStack.length > 0) {
          ifdefStack[ifdefStack.length - 1] = {
            ice40Only: ICE40_MACRO_RE.test(arg),
            inElse: false,
          };
        } else if (kw === 'endif' && ifdefStack.length > 0) {
          ifdefStack.pop();
        }
        out.push(dirMatch[0]);
        i += dirMatch[0].length;
        continue;
      }
    }

    // Attempt to match unguarded SB_IO or SB_GB instance
    if (!isInsideIce40Guard() && !isIdentChar(work[i - 1])) {
      const primMatch = work.slice(i).match(/^(SB_IO|SB_GB)\b/);
      if (primMatch) {
        const prim = primMatch[1];
        let p = skipVerilogTrivia(work, i + prim.length);
        let params: Record<string, string> = {};

        // Optional #( ... ) parameter override block
        if (work[p] === '#') {
          p = skipVerilogTrivia(work, p + 1);
          if (work[p] === '(') {
            const closeParam = findMatchingParen(work, p);
            if (closeParam !== -1) {
              params = parseNamedConnections(work.slice(p + 1, closeParam));
              p = skipVerilogTrivia(work, closeParam + 1);
            }
          }
        }

        // Instance identifier
        const instMatch = work.slice(p).match(/^([a-zA-Z_][a-zA-Z0-9_$]*)/);
        if (instMatch) {
          const instName = instMatch[1];
          p = skipVerilogTrivia(work, p + instName.length);
          if (work[p] === '(') {
            const closePorts = findMatchingParen(work, p);
            if (closePorts !== -1) {
              const ports = parseNamedConnections(work.slice(p + 1, closePorts));
              let afterPorts = skipVerilogTrivia(work, closePorts + 1);
              if (work[afterPorts] === ';') {
                afterPorts++;

                if (prim === 'SB_IO') {
                  const pkg = ports.PACKAGE_PIN;
                  const din0 = ports.D_IN_0;
                  const din1 = ports.D_IN_1;
                  const dout0 = ports.D_OUT_0;
                  const oe = ports.OUTPUT_ENABLE;
                  const hasActiveDout = Boolean(dout0) && !isConstZeroVerilogExpr(dout0);
                  const oeForcedOff = isConstZeroVerilogExpr(oe);
                  const hasInput = Boolean(din0 || din1);

                  const lines: string[] = [];
                  if (pkg) {
                    const pullNote =
                      params.PULLUP && !isConstZeroVerilogExpr(params.PULLUP)
                        ? '; apply PULLMODE=UP via LPF'
                        : '';
                    if (hasInput && (!hasActiveDout || oeForcedOff)) {
                      lines.push(
                        `// [ECP5 Auto-Port] Converted iCE40 SB_IO '${instName}' (input${pullNote})`
                      );
                      if (din0) lines.push(`assign ${din0} = ${pkg};`);
                      if (din1 && din1 !== din0) lines.push(`assign ${din1} = ${pkg};`);
                      conversions.push(`SB_IO '${instName}' -> ECP5 input passthrough`);
                    } else if (!hasInput && dout0) {
                      lines.push(
                        `// [ECP5 Auto-Port] Converted iCE40 SB_IO '${instName}' (output)`
                      );
                      if (oe && !isConstOneVerilogExpr(oe)) {
                        lines.push(`assign ${pkg} = (${oe}) ? ${dout0} : 1'bz;`);
                      } else {
                        lines.push(`assign ${pkg} = ${dout0};`);
                      }
                      conversions.push(`SB_IO '${instName}' -> ECP5 output driver`);
                    } else if (hasInput && dout0) {
                      lines.push(
                        `// [ECP5 Auto-Port] Converted iCE40 SB_IO '${instName}' (bidir${pullNote})`
                      );
                      const oeExpr = oe || "1'b1";
                      lines.push(`assign ${pkg} = (${oeExpr}) ? ${dout0} : 1'bz;`);
                      if (din0) lines.push(`assign ${din0} = ${pkg};`);
                      if (din1 && din1 !== din0) lines.push(`assign ${din1} = ${pkg};`);
                      conversions.push(`SB_IO '${instName}' -> ECP5 tri-state bidir`);
                    } else {
                      lines.push(
                        `// [ECP5 Auto-Port] Removed unused iCE40 SB_IO '${instName}'`
                      );
                      conversions.push(`SB_IO '${instName}' -> removed unused IO cell`);
                    }
                    out.push(lines.join('\n'));
                    i = afterPorts;
                    continue;
                  }
                } else if (prim === 'SB_GB') {
                  const sigIn = ports.USER_SIGNAL_TO_GLOBAL_BUFFER;
                  const sigOut = ports.GLOBAL_BUFFER_OUTPUT;
                  if (sigIn && sigOut) {
                    out.push(
                      `// [ECP5 Auto-Port] Converted iCE40 SB_GB '${instName}'\nassign ${sigOut} = ${sigIn};`
                    );
                    conversions.push(`SB_GB '${instName}' -> ECP5 direct wire`);
                    i = afterPorts;
                    continue;
                  }
                }
              }
            }
          }
        }
      }
    }

    out.push(work[i]);
    i++;
  }

  return { code: out.join(''), conversions };
}

/**
 * Finds any unguarded iCE40-only primitive names remaining in Verilog source
 * (ignoring comments and `` `ifdef __ICESTORM__ `` branches).
 */
export function detectUnmappedIce40Primitives(source: string): string[] {
  if (!source) return [];
  const found = new Set<string>();
  const primSet = new Set<string>(ICE40_PRIMITIVE_NAMES);
  const ifdefStack: Array<{ ice40Only: boolean; inElse: boolean }> = [];
  const isInsideIce40Guard = () => ifdefStack.some((f) => f.ice40Only && !f.inElse);

  let i = 0;
  while (i < source.length) {
    if (source[i] === '/' && source[i + 1] === '/') {
      const nl = source.indexOf('\n', i + 2);
      i = nl === -1 ? source.length : nl + 1;
      continue;
    }
    if (source[i] === '/' && source[i + 1] === '*') {
      const endIdx = source.indexOf('*/', i + 2);
      i = endIdx === -1 ? source.length : endIdx + 2;
      continue;
    }
    if (source[i] === '"') {
      i++;
      while (i < source.length && source[i] !== '"') {
        if (source[i] === '\\') i++;
        i++;
      }
      i++;
      continue;
    }
    if (source[i] === '`') {
      const dirMatch = source.slice(i).match(/^`(ifdef|ifndef|elsif|else|endif)\b([^\n]*)/);
      if (dirMatch) {
        const kw = dirMatch[1];
        const arg = dirMatch[2] || '';
        if (kw === 'ifdef') {
          ifdefStack.push({ ice40Only: ICE40_MACRO_RE.test(arg), inElse: false });
        } else if (kw === 'ifndef') {
          ifdefStack.push({ ice40Only: false, inElse: false });
        } else if (kw === 'else' && ifdefStack.length > 0) {
          ifdefStack[ifdefStack.length - 1].inElse = true;
        } else if (kw === 'elsif' && ifdefStack.length > 0) {
          ifdefStack[ifdefStack.length - 1] = {
            ice40Only: ICE40_MACRO_RE.test(arg),
            inElse: false,
          };
        } else if (kw === 'endif' && ifdefStack.length > 0) {
          ifdefStack.pop();
        }
        i += dirMatch[0].length;
        continue;
      }
    }
    if (!isInsideIce40Guard() && !isIdentChar(source[i - 1])) {
      const idMatch = source.slice(i).match(/^([A-Z][A-Z0-9_]*)\b/);
      if (idMatch) {
        if (primSet.has(idMatch[1])) {
          found.add(idMatch[1]);
        }
        i += idMatch[1].length;
        continue;
      }
    }
    i++;
  }

  return Array.from(found);
}

export interface ParsedToolchainMetrics {
  lutsUsed: number;
  ebrUsed: number;
  pllUsed: number;
  achievedFreqMhz: number;
  wnsNs: number;
  tnsNs: number;
  bitstreamBytes: number;
  criticalPaths: TimingPath[];
}

export function parseToolchainLogs(
  yosysLines: string[],
  nextpnrLines: string[],
  bitstreamBytes = 0,
  targetFreqMhz = 50
): ParsedToolchainMetrics {
  const allNextpnr = nextpnrLines.join('\n');
  const allYosys = yosysLines.join('\n');

  let lutsUsed = 0;
  let ebrUsed = 0;
  let pllUsed = 0;

  // nextpnr-ecp5 utilisation summary format:
  // Info:            TRELLIS_SLICE:   123/12144     1%
  // Info:                   DP16KD:     2/   56     3%
  // Info:                  EHXPLLL:     1/    2    50%
  const sliceMatch = allNextpnr.match(/TRELLIS_SLICE:\s*(\d+)\s*\/\s*\d+/);
  const lut4Yosys = allYosys.match(/\bLUT4\s+(\d+)/);
  if (lut4Yosys) {
    lutsUsed = Number(lut4Yosys[1]);
  } else if (sliceMatch) {
    lutsUsed = Number(sliceMatch[1]) * 2;
  }

  const ebrNextpnr = allNextpnr.match(/DP16KD:\s*(\d+)\s*\/\s*\d+/);
  const ebrYosys = allYosys.match(/\bDP16KD\s+(\d+)/);
  if (ebrNextpnr) ebrUsed = Number(ebrNextpnr[1]);
  else if (ebrYosys) ebrUsed = Number(ebrYosys[1]);

  const pllNextpnr = allNextpnr.match(/EHXPLLL:\s*(\d+)\s*\/\s*\d+/);
  const pllYosys = allYosys.match(/\bEHXPLLL\s+(\d+)/);
  if (pllNextpnr) pllUsed = Number(pllNextpnr[1]);
  else if (pllYosys) pllUsed = Number(pllYosys[1]);

  // Max frequency for clock '...' : 84.32 MHz (PASS at 50.00 MHz)
  let achievedFreqMhz = 0;
  const freqMatches = Array.from(
    allNextpnr.matchAll(/Max frequency for clock\s+'[^']+'\s*:\s*([0-9.]+)\s*MHz/gi)
  );
  if (freqMatches.length > 0) {
    const freqs = freqMatches.map((m) => Number(m[1])).filter((n) => Number.isFinite(n) && n > 0);
    if (freqs.length > 0) achievedFreqMhz = Math.min(...freqs);
  }

  const periodTarget = 1000 / Math.max(1, targetFreqMhz);
  const periodAchieved = achievedFreqMhz > 0 ? 1000 / achievedFreqMhz : periodTarget;
  const wnsNs = achievedFreqMhz > 0 ? Number((periodTarget - periodAchieved).toFixed(2)) : 0;
  const tnsNs = wnsNs < 0 ? wnsNs : 0;

  const criticalPaths: TimingPath[] = [];
  const critMatches = Array.from(
    allNextpnr.matchAll(/Max delay\s+([^\s]+)\s*->\s*([^\s:]+)\s*:\s*([0-9.]+)\s*ns/gi)
  );
  for (const m of critMatches.slice(0, 8)) {
    const delayNs = Number(m[3]);
    criticalPaths.push({
      source: m[1],
      destination: m[2],
      type: 'Net (Route)',
      delayNs,
      slackNs: Number((periodTarget - delayNs).toFixed(2)),
    });
  }

  return {
    lutsUsed,
    ebrUsed,
    pllUsed,
    achievedFreqMhz,
    wnsNs,
    tnsNs,
    bitstreamBytes,
    criticalPaths,
  };
}
