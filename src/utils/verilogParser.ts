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
