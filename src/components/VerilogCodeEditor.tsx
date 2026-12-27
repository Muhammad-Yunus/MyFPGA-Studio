import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { VerilogDiagnostic, lintVerilogSource } from '../utils/verilogLinter';
import {
  CompletionQueryResult,
  VerilogCompletionItem,
  VerilogCompletionKind,
  getVerilogCompletions,
} from '../utils/verilogAutocomplete';

interface VerilogCodeEditorProps {
  value: string;
  onChange?: (next: string) => void;
  readOnly?: boolean;
  className?: string;
  heightClassName?: string;
  fontSize?: 'sm' | 'md';
  showDiagnostics?: boolean;
  unsavedErrorMessage?: string;
  enableAiEdit?: boolean;
  onDiagnosticsChange?: (diagnostics: VerilogDiagnostic[]) => void;
}

interface AiEditProposal {
  refused: boolean;
  summary: string;
  updatedCode: string;
  errorCount: number;
  repaired: boolean;
  verified: boolean;
  baseCode: string;
}

interface DiffLine {
  type: 'same' | 'add' | 'del';
  text: string;
}

const COMPLETION_BADGE_STYLES: Record<
  VerilogCompletionKind,
  { tag: string; cls: string }
> = {
  port: { tag: 'PORT', cls: 'bg-teal-500/20 text-teal-300 border-teal-500/30' },
  reg: { tag: 'REG', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
  wire: { tag: 'WIRE', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/30' },
  param: { tag: 'PRM', cls: 'bg-purple-500/20 text-purple-300 border-purple-500/30' },
  primitive: { tag: 'ECP5', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  pin: { tag: 'PIN', cls: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30' },
  keyword: { tag: 'KW', cls: 'bg-slate-700/70 text-sky-300 border-slate-600' },
  directive: { tag: 'DIR', cls: 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/30' },
  system: { tag: 'SYS', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-500/30' },
  snippet: { tag: 'SNIP', cls: 'bg-orange-500/20 text-orange-300 border-orange-500/30' },
  func: { tag: 'FN', cls: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30' },
  inst: { tag: 'INST', cls: 'bg-slate-700/70 text-slate-300 border-slate-600' },
};

function computeCompactDiff(before: string, after: string): { lines: DiffLine[]; added: number; removed: number } {
  const a = before.split('\n');
  const b = after.split('\n');
  // Trim matching prefix & suffix first so LCS stays tiny and fast
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const midA = a.slice(prefix, a.length - suffix);
  const midB = b.slice(prefix, b.length - suffix);
  const diff: DiffLine[] = [];

  if (prefix > 0) {
    diff.push({ type: 'same', text: a[prefix - 1] });
  }

  if (midA.length * midB.length <= 25000) {
    // Classic LCS DP on the changed middle region
    const m = midA.length;
    const n = midB.length;
    const dp: number[] = new Array((m + 1) * (n + 1)).fill(0);
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (midA[i] === midB[j]) {
          dp[i * (n + 1) + j] = dp[(i + 1) * (n + 1) + (j + 1)] + 1;
        } else {
          dp[i * (n + 1) + j] = Math.max(
            dp[(i + 1) * (n + 1) + j],
            dp[i * (n + 1) + (j + 1)]
          );
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        diff.push({ type: 'same', text: midA[i] });
        i++;
        j++;
      } else if (dp[(i + 1) * (n + 1) + j] >= dp[i * (n + 1) + (j + 1)]) {
        diff.push({ type: 'del', text: midA[i] });
        i++;
      } else {
        diff.push({ type: 'add', text: midB[j] });
        j++;
      }
    }
    while (i < m) {
      diff.push({ type: 'del', text: midA[i++] });
    }
    while (j < n) {
      diff.push({ type: 'add', text: midB[j++] });
    }
  } else {
    for (const line of midA) diff.push({ type: 'del', text: line });
    for (const line of midB) diff.push({ type: 'add', text: line });
  }

  if (suffix > 0) {
    diff.push({ type: 'same', text: a[a.length - suffix] });
  }

  let added = 0;
  let removed = 0;
  for (const d of diff) {
    if (d.type === 'add') added++;
    else if (d.type === 'del') removed++;
  }
  return { lines: diff, added, removed };
}

const VERILOG_KEYWORDS = new Set([
  'module',
  'endmodule',
  'input',
  'output',
  'inout',
  'wire',
  'reg',
  'logic',
  'parameter',
  'localparam',
  'assign',
  'always',
  'always_ff',
  'always_comb',
  'posedge',
  'negedge',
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
  'generate',
  'endgenerate',
  'genvar',
  'integer',
  'signed',
  'unsigned',
  'function',
  'endfunction',
  'task',
  'endtask',
  'initial',
  'or',
  'and',
]);

const ECP5_PRIMITIVES = new Set([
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
]);

type TokenType =
  | 'comment'
  | 'string'
  | 'directive'
  | 'keyword'
  | 'primitive'
  | 'number'
  | 'system'
  | 'operator'
  | 'identifier'
  | 'plain';

const TOKEN_COLORS: Record<TokenType, string> = {
  comment: 'text-slate-500 italic',
  string: 'text-amber-300',
  directive: 'text-purple-400',
  keyword: 'text-sky-400 font-medium',
  primitive: 'text-teal-300 font-semibold',
  number: 'text-pink-400',
  system: 'text-emerald-300',
  operator: 'text-slate-400',
  identifier: 'text-slate-100',
  plain: 'text-slate-200',
};

function tokenizeVerilog(code: string): Array<{ type: TokenType; text: string }> {
  const tokens: Array<{ type: TokenType; text: string }> = [];
  const regex =
    /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|`[a-zA-Z_]\w*|\$[a-zA-Z_]\w*|\d+'[sS]?[bBdDhHoO][0-9a-fA-F_xzXZ?]+|\b\d+(?:\.\d+)?\b|\b[a-zA-Z_]\w*\b|[<>=!~&|^+\-*/%?:;,.()[\]{}]+|\s+)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(code)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'plain', text: code.slice(lastIndex, match.index) });
    }
    const text = match[0];
    let type: TokenType = 'plain';

    if (text.startsWith('//') || text.startsWith('/*')) {
      type = 'comment';
    } else if (text.startsWith('"')) {
      type = 'string';
    } else if (text.startsWith('`')) {
      type = 'directive';
    } else if (text.startsWith('$')) {
      type = 'system';
    } else if (/^\d/.test(text)) {
      type = 'number';
    } else if (/^[a-zA-Z_]/.test(text)) {
      if (VERILOG_KEYWORDS.has(text)) {
        type = 'keyword';
      } else if (ECP5_PRIMITIVES.has(text)) {
        type = 'primitive';
      } else {
        type = 'identifier';
      }
    } else if (!/^\s+$/.test(text)) {
      type = 'operator';
    }

    tokens.push({ type, text });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < code.length) {
    tokens.push({ type: 'plain', text: code.slice(lastIndex) });
  }

  return tokens;
}

function getLineColFromOffset(text: string, offset: number): { line: number; col: number } {
  let line = 1;
  let col = 1;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === '\n') {
      line++;
      col = 1;
    } else {
      col++;
    }
  }
  return { line, col };
}

function getOffsetFromLineCol(lines: string[], targetLine: number, targetCol: number): number {
  let offset = 0;
  const clampedLine = Math.max(1, Math.min(lines.length, targetLine));
  for (let i = 0; i < clampedLine - 1; i++) {
    offset += lines[i].length + 1;
  }
  const lineLen = lines[clampedLine - 1]?.length ?? 0;
  return offset + Math.max(0, Math.min(lineLen, targetCol - 1));
}

function buildDiagnosticUnderlineLine(lineText: string, diags: VerilogDiagnostic[]): React.ReactNode {
  const sorted = [...diags].sort((a, b) => a.column - b.column);
  const len = lineText.length;
  const segments: Array<{ start: number; end: number; severity: 'error' | 'warning'; message: string }> = [];

  for (const d of sorted) {
    const start = Math.max(0, Math.min(len, d.column - 1));
    const end = Math.max(start + 1, Math.min(len + 1, d.endColumn - 1));
    const prev = segments[segments.length - 1];
    if (prev && start < prev.end) {
      if (d.severity === 'error') prev.severity = 'error';
      prev.end = Math.max(prev.end, end);
      continue;
    }
    segments.push({ start, end, severity: d.severity, message: d.message });
  }

  const parts: React.ReactNode[] = [];
  let cursor = 0;

  segments.forEach((seg, idx) => {
    if (seg.start > cursor) {
      parts.push(
        <span key={`sp-${idx}`} className="text-transparent">
          {lineText.slice(cursor, seg.start)}
        </span>
      );
    }
    const isEndMarker = seg.start >= len;
    const spanText = isEndMarker ? ' ' : lineText.slice(seg.start, Math.min(len, seg.end)) || ' ';
    parts.push(
      <span
        key={`err-${idx}`}
        className={
          seg.severity === 'error'
            ? isEndMarker
              ? 'text-transparent border-b-2 border-dashed border-rose-500 bg-rose-500/20'
              : 'text-transparent underline decoration-wavy decoration-rose-500 decoration-[1.5px] underline-offset-[3px] bg-rose-500/10'
            : 'text-transparent underline decoration-wavy decoration-amber-400 decoration-[1.5px] underline-offset-[3px] bg-amber-500/10'
        }
      >
        {spanText}
      </span>
    );
    cursor = Math.min(len, seg.end);
  });

  if (cursor < len) {
    parts.push(
      <span key="tail" className="text-transparent">
        {lineText.slice(cursor)}
      </span>
    );
  }

  return parts;
}

export const VerilogCodeEditor: React.FC<VerilogCodeEditorProps> = ({
  value,
  onChange,
  readOnly = false,
  className = '',
  heightClassName = 'h-56',
  fontSize = 'sm',
  showDiagnostics = true,
  unsavedErrorMessage,
  enableAiEdit = true,
  onDiagnosticsChange,
}) => {
  const gutterRef = useRef<HTMLDivElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const diagLayerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editorBodyRef = useRef<HTMLDivElement>(null);
  const aiInputRef = useRef<HTMLInputElement>(null);

  const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [problemsExpanded, setProblemsExpanded] = useState<boolean>(false);

  // Autocomplete state
  const [completion, setCompletion] = useState<CompletionQueryResult | null>(null);
  const [completionIdx, setCompletionIdx] = useState(0);
  const [completionPos, setCompletionPos] = useState<{ top: number; left: number; flipUp: boolean }>({
    top: 24,
    left: 12,
    flipUp: false,
  });

  // Grounded AI inline editor state
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiProposal, setAiProposal] = useState<AiEditProposal | null>(null);
  const [aiSelection, setAiSelection] = useState<{
    startLine: number;
    endLine: number;
    text: string;
  } | null>(null);

  const lines = useMemo(() => value.split('\n'), [value]);
  const tokens = useMemo(() => tokenizeVerilog(value), [value]);

  const diagnostics = useMemo(
    () => (showDiagnostics ? lintVerilogSource(value) : []),
    [value, showDiagnostics]
  );

  const errorCount = useMemo(
    () => diagnostics.filter((d) => d.severity === 'error').length,
    [diagnostics]
  );
  const warningCount = useMemo(
    () => diagnostics.filter((d) => d.severity === 'warning').length,
    [diagnostics]
  );

  const diagnosticsByLine = useMemo(() => {
    const map = new Map<number, VerilogDiagnostic[]>();
    for (const d of diagnostics) {
      const list = map.get(d.line) || [];
      list.push(d);
      map.set(d.line, list);
    }
    return map;
  }, [diagnostics]);

  useEffect(() => {
    onDiagnosticsChange?.(diagnostics);
  }, [diagnostics, onDiagnosticsChange]);

  // Automatically reveal Problems panel when errors appear so typos are spotted immediately
  useEffect(() => {
    if (errorCount > 0) {
      setProblemsExpanded(true);
    } else if (diagnostics.length === 0) {
      setProblemsExpanded(false);
    }
  }, [errorCount, diagnostics.length]);

  // Keep newly-mounted diagnostic overlay synced to current textarea/pre scroll position
  // (crucial when user types an error while scrolled to the bottom of a long file like ecppll.v)
  useEffect(() => {
    if (textareaRef.current) {
      if (diagLayerRef.current) {
        diagLayerRef.current.scrollTop = textareaRef.current.scrollTop;
        diagLayerRef.current.scrollLeft = textareaRef.current.scrollLeft;
      }
      if (gutterRef.current) {
        gutterRef.current.scrollTop = textareaRef.current.scrollTop;
      }
    } else if (preRef.current) {
      if (diagLayerRef.current) {
        diagLayerRef.current.scrollTop = preRef.current.scrollTop;
        diagLayerRef.current.scrollLeft = preRef.current.scrollLeft;
      }
    }
  }, [diagnostics, value]);

  const lineHeightPx = fontSize === 'md' ? 22 : 19;
  const textMetrics =
    fontSize === 'md'
      ? 'text-[13px] leading-[22px]'
      : 'text-[11.5px] leading-[19px]';

  const syncFromTextarea = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (preRef.current) {
      preRef.current.scrollTop = ta.scrollTop;
      preRef.current.scrollLeft = ta.scrollLeft;
    }
    if (diagLayerRef.current) {
      diagLayerRef.current.scrollTop = ta.scrollTop;
      diagLayerRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  };

  const syncFromPre = () => {
    const pre = preRef.current;
    if (!pre) return;
    if (gutterRef.current) {
      gutterRef.current.scrollTop = pre.scrollTop;
    }
    if (diagLayerRef.current) {
      diagLayerRef.current.scrollTop = pre.scrollTop;
      diagLayerRef.current.scrollLeft = pre.scrollLeft;
    }
  };

  const updateCursor = (el: HTMLTextAreaElement) => {
    setCursorPos(getLineColFromOffset(el.value, el.selectionStart || 0));
  };

  const charWidthPx = fontSize === 'md' ? 7.82 : 6.92;

  const updateCompletionPopup = useCallback(
    (code: string, cursorOffset: number, force = false) => {
      if (readOnly) {
        setCompletion(null);
        return;
      }
      const result = getVerilogCompletions(code, cursorOffset, { force });
      if (result.items.length === 0) {
        setCompletion(null);
        return;
      }
      const lc = getLineColFromOffset(code, cursorOffset);
      const ta = textareaRef.current;
      const bodyHeight = editorBodyRef.current?.clientHeight ?? 240;
      const scrollTop = ta?.scrollTop ?? 0;
      const scrollLeft = ta?.scrollLeft ?? 0;
      const caretTop = 10 + (lc.line - 1) * lineHeightPx - scrollTop;
      const caretLeft = 10 + (lc.col - 1) * charWidthPx - scrollLeft;
      const flipUp = caretTop + lineHeightPx + 180 > bodyHeight && caretTop > 160;
      setCompletionPos({
        top: Math.max(8, flipUp ? caretTop - 4 : caretTop + lineHeightPx + 2),
        left: Math.max(6, caretLeft),
        flipUp,
      });
      setCompletion(result);
      setCompletionIdx(0);
    },
    [readOnly, lineHeightPx, charWidthPx]
  );

  const applyCompletion = useCallback(
    (item: VerilogCompletionItem) => {
      if (!completion || !textareaRef.current || readOnly) return;
      const ta = textareaRef.current;
      const before = value.slice(0, completion.replaceStart);
      const after = value.slice(completion.replaceEnd);
      const nextValue = `${before}${item.insertText}${after}`;
      const nextCaret =
        completion.replaceStart + (item.caretOffset ?? item.insertText.length);
      onChange?.(nextValue);
      setCompletion(null);
      requestAnimationFrame(() => {
        if (!textareaRef.current) return;
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextCaret, nextCaret);
        setCursorPos(getLineColFromOffset(nextValue, nextCaret));
      });
    },
    [completion, value, onChange, readOnly]
  );

  const openAiInlineBar = useCallback(() => {
    if (readOnly || !enableAiEdit) return;
    setCompletion(null);
    setAiError(null);
    setAiProposal(null);
    const ta = textareaRef.current;
    if (ta && ta.selectionEnd > ta.selectionStart) {
      const start = getLineColFromOffset(value, ta.selectionStart);
      const end = getLineColFromOffset(value, ta.selectionEnd);
      setAiSelection({
        startLine: start.line,
        endLine: end.line,
        text: value.slice(ta.selectionStart, ta.selectionEnd),
      });
    } else {
      setAiSelection(null);
    }
    setAiOpen(true);
    requestAnimationFrame(() => aiInputRef.current?.focus());
  }, [readOnly, enableAiEdit, value]);

  const closeAiInlineBar = useCallback(() => {
    setAiOpen(false);
    setAiError(null);
    setAiProposal(null);
    setAiLoading(false);
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, []);

  const submitAiEdit = useCallback(
    async (instructionOverride?: string) => {
      const instruction = (instructionOverride ?? aiPrompt).trim();
      if (!instruction || aiLoading || readOnly) return;
      setAiLoading(true);
      setAiError(null);
      setAiProposal(null);
      try {
        const res = await fetch('/api/ai/verilog-edit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            instruction,
            code: value,
            selection: aiSelection,
            diagnostics: diagnostics.slice(0, 15).map((d) => ({
              line: d.line,
              column: d.column,
              message: d.message,
              severity: d.severity,
            })),
          }),
        });
        const data = (await res.json()) as {
          error?: string;
          refused?: boolean;
          summary?: string;
          updatedCode?: string;
          errorCount?: number;
          repaired?: boolean;
          verified?: boolean;
        };
        if (!res.ok) {
          setAiError(data.error || `AI request failed (${res.status}).`);
          return;
        }
        setAiProposal({
          refused: Boolean(data.refused),
          summary: data.summary || '',
          updatedCode: data.updatedCode || '',
          errorCount: Number(data.errorCount || 0),
          repaired: Boolean(data.repaired),
          verified: Boolean(data.verified),
          baseCode: value,
        });
      } catch {
        setAiError('Could not reach the server for AI Verilog editing.');
      } finally {
        setAiLoading(false);
      }
    },
    [aiPrompt, aiLoading, readOnly, value, aiSelection, diagnostics]
  );

  const acceptAiProposal = useCallback(() => {
    if (!aiProposal || aiProposal.refused || !aiProposal.updatedCode) return;
    onChange?.(aiProposal.updatedCode);
    setAiProposal(null);
    setAiPrompt('');
    setAiOpen(false);
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, [aiProposal, onChange]);

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Open grounded AI inline editor via Ctrl+K / Cmd+K
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      if (!readOnly && enableAiEdit) {
        e.preventDefault();
        openAiInlineBar();
      }
      return;
    }

    // Force-trigger Verilog autocomplete via Ctrl+Space
    if (e.ctrlKey && e.code === 'Space') {
      e.preventDefault();
      updateCompletionPopup(e.currentTarget.value, e.currentTarget.selectionStart || 0, true);
      return;
    }

    // Autocomplete navigation
    if (completion && completion.items.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setCompletionIdx((prev) => (prev + 1) % completion.items.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setCompletionIdx(
          (prev) => (prev - 1 + completion.items.length) % completion.items.length
        );
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        applyCompletion(completion.items[completionIdx]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setCompletion(null);
        return;
      }
    }

    // Nice 2-space Tab indentation when autocomplete is closed
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart || 0;
      const end = ta.selectionEnd || 0;
      const nextValue = `${ta.value.slice(0, start)}  ${ta.value.slice(end)}`;
      onChange?.(nextValue);
      requestAnimationFrame(() => {
        if (!textareaRef.current) return;
        textareaRef.current.setSelectionRange(start + 2, start + 2);
        setCursorPos(getLineColFromOffset(nextValue, start + 2));
      });
    }
  };

  const proposalDiff = useMemo(() => {
    if (!aiProposal || aiProposal.refused || !aiProposal.updatedCode) return null;
    return computeCompactDiff(aiProposal.baseCode, aiProposal.updatedCode);
  }, [aiProposal]);

  const jumpToDiagnostic = (diag: VerilogDiagnostic) => {
    const scrollTargetTop = Math.max(0, (diag.line - 3) * lineHeightPx);
    if (textareaRef.current && !readOnly) {
      const ta = textareaRef.current;
      const startOff = getOffsetFromLineCol(lines, diag.line, diag.column);
      const endOff = Math.max(
        startOff,
        getOffsetFromLineCol(lines, diag.line, Math.max(diag.column, diag.endColumn))
      );
      ta.focus();
      ta.setSelectionRange(startOff, endOff);
      ta.scrollTop = scrollTargetTop;
      syncFromTextarea();
      setCursorPos({ line: diag.line, col: diag.column });
    } else if (preRef.current) {
      preRef.current.scrollTop = scrollTargetTop;
      syncFromPre();
    }
  };

  return (
    <div
      className={`flex flex-col overflow-hidden rounded border bg-[#0F172A] ${
        errorCount > 0 ? 'border-rose-500/60' : 'border-[#1E293B]'
      } ${heightClassName} ${className}`}
    >
      {/* Grounded Verilog-Only Inline AI Editor Bar (Ctrl+K) */}
      {!readOnly && enableAiEdit && aiOpen && (
        <div className="shrink-0 border-b border-sky-500/40 bg-[#0D1526] px-2.5 py-2 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span className="text-[10.5px] font-semibold text-slate-200 truncate">
                Verilog-2001 AI Inline Edit
              </span>
              <span className="font-mono text-[9.5px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 shrink-0">
                {aiSelection ? `Ln ${aiSelection.startLine}–${aiSelection.endLine}` : 'Full module'}
              </span>
            </div>
            <button
              type="button"
              onClick={closeAiInlineBar}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              title="Close AI inline editor (Esc)"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitAiEdit();
            }}
            className="flex items-center gap-1.5"
          >
            <input
              ref={aiInputRef}
              type="text"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  closeAiInlineBar();
                }
              }}
              placeholder="Describe a Verilog-2001 edit (e.g. add active-low reset, fix typo)..."
              className="flex-1 min-w-0 rounded border border-slate-700 bg-[#080E1A] px-2 py-1 font-mono text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={aiLoading || !aiPrompt.trim()}
              className="inline-flex items-center gap-1 rounded bg-sky-600 px-2.5 py-1 text-[10.5px] font-medium text-white hover:bg-sky-500 disabled:opacity-50 shrink-0"
            >
              {aiLoading ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Editing</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3 h-3" />
                  <span>Apply</span>
                </>
              )}
            </button>
          </form>

          <div className="flex items-center gap-1 flex-wrap">
            {errorCount > 0 && (
              <button
                type="button"
                disabled={aiLoading}
                onClick={() => {
                  const p = 'Fix all Verilog-2001 syntax and linter errors while preserving existing logic and ports.';
                  setAiPrompt(p);
                  void submitAiEdit(p);
                }}
                className="rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[9.5px] font-medium text-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
              >
                Fix {errorCount} {errorCount === 1 ? 'error' : 'errors'}
              </button>
            )}
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => {
                const p = 'Add concise inline Verilog comments explaining each signal and block without changing behavior.';
                setAiPrompt(p);
                void submitAiEdit(p);
              }}
              className="rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 text-[9.5px] text-slate-300 hover:bg-slate-700 disabled:opacity-50"
            >
              Add comments
            </button>
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => {
                const p = 'Add synchronous active-low reset handling in Verilog-2001 where registers are updated.';
                setAiPrompt(p);
                void submitAiEdit(p);
              }}
              className="rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 text-[9.5px] text-slate-300 hover:bg-slate-700 disabled:opacity-50"
            >
              Add reset
            </button>
          </div>

          {aiError && (
            <div className="flex items-start gap-1.5 rounded border border-rose-500/40 bg-rose-950/50 px-2 py-1 text-[10.5px] text-rose-300">
              <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span className="flex-1 min-w-0 break-words">{aiError}</span>
            </div>
          )}

          {aiProposal && aiProposal.refused && (
            <div className="flex items-start gap-1.5 rounded border border-amber-500/40 bg-amber-950/40 px-2 py-1 text-[10.5px] text-amber-200">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span className="flex-1 min-w-0 break-words">{aiProposal.summary}</span>
            </div>
          )}

          {aiProposal && !aiProposal.refused && proposalDiff && (
            <div className="rounded border border-slate-700 bg-[#080E1A] overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-2 py-1 border-b border-slate-800 bg-slate-900/80 flex-wrap">
                <div className="flex items-center gap-1.5 min-w-0">
                  {aiProposal.errorCount === 0 ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-400 shrink-0">
                      <ShieldCheck className="w-3 h-3" />
                      {aiProposal.repaired ? 'Auto-repaired · 0 errors' : 'Lint passed · 0 errors'}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-rose-400 shrink-0">
                      <ShieldAlert className="w-3 h-3" />
                      {aiProposal.errorCount} lint {aiProposal.errorCount === 1 ? 'error' : 'errors'}
                    </span>
                  )}
                  <span className="font-mono text-[10px] text-slate-400 shrink-0">
                    +{proposalDiff.added} / -{proposalDiff.removed}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setAiProposal(null)}
                    className="rounded border border-slate-600 bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:bg-slate-700"
                  >
                    Discard
                  </button>
                  <button
                    type="button"
                    onClick={acceptAiProposal}
                    className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-emerald-500"
                  >
                    <Check className="w-3 h-3" />
                    Accept
                  </button>
                </div>
              </div>
              {aiProposal.summary && (
                <div className="px-2 py-1 text-[10.5px] text-slate-300 border-b border-slate-800/70">
                  {aiProposal.summary}
                </div>
              )}
              <div className="max-h-36 overflow-auto font-mono text-[10.5px] leading-[17px]">
                {proposalDiff.lines.length === 0 ? (
                  <div className="px-2 py-1.5 text-slate-500 italic">No line changes proposed.</div>
                ) : (
                  proposalDiff.lines.map((dl, idx) => (
                    <div
                      key={idx}
                      className={`px-2 whitespace-pre ${
                        dl.type === 'add'
                          ? 'bg-emerald-500/15 text-emerald-200'
                          : dl.type === 'del'
                          ? 'bg-rose-500/15 text-rose-200 line-through decoration-rose-400/60'
                          : 'text-slate-400'
                      }`}
                    >
                      <span className="inline-block w-3 select-none opacity-70">
                        {dl.type === 'add' ? '+' : dl.type === 'del' ? '-' : ' '}
                      </span>
                      {dl.text || ' '}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Editor Body */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Line Numbers Gutter with Error/Warning Indicators */}
        <div
          ref={gutterRef}
          aria-hidden="true"
          className={`w-12 shrink-0 overflow-hidden select-none border-r border-slate-800/90 bg-[#0B1120] py-2.5 pr-2 text-right font-mono tabular-nums ${textMetrics}`}
        >
          {lines.map((_, idx) => {
            const lineNo = idx + 1;
            const lineDiags = diagnosticsByLine.get(lineNo);
            const hasError = lineDiags?.some((d) => d.severity === 'error');
            const hasWarn = !hasError && lineDiags?.some((d) => d.severity === 'warning');
            const tooltip = lineDiags
              ?.map((d) => `[${d.severity.toUpperCase()}] Ln ${d.line}:${d.column} — ${d.message}`)
              .join('\n');

            return (
              <div
                key={idx}
                title={tooltip}
                className={`relative flex items-center justify-end gap-1 ${
                  hasError
                    ? 'bg-rose-500/20 text-rose-300 font-semibold'
                    : hasWarn
                    ? 'bg-amber-500/15 text-amber-300 font-medium'
                    : 'text-slate-500'
                }`}
              >
                {hasError && (
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-500 shrink-0 ml-1" />
                )}
                {hasWarn && (
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400 shrink-0 ml-1" />
                )}
                <span>{lineNo}</span>
              </div>
            );
          })}
        </div>

        {/* Synchronized Diagnostic Overlay + Highlighted Layer + Optional Editable Textarea */}
        <div ref={editorBodyRef} className="relative flex-1 min-w-0 overflow-hidden">
          {/* Diagnostic line-wash & wavy underline overlay */}
          {showDiagnostics && diagnostics.length > 0 && (
            <div
              ref={diagLayerRef}
              aria-hidden="true"
              style={{ tabSize: 2 }}
              className={`pointer-events-none select-none absolute inset-0 overflow-hidden p-2.5 font-mono whitespace-pre ${textMetrics}`}
            >
              {lines.map((lineText, idx) => {
                const lineDiags = diagnosticsByLine.get(idx + 1);
                if (!lineDiags) {
                  return (
                    <div key={idx} className="text-transparent">
                      {lineText || ' '}
                    </div>
                  );
                }
                const hasError = lineDiags.some((d) => d.severity === 'error');
                return (
                  <div
                    key={idx}
                    className={
                      hasError ? 'bg-rose-500/12 -mx-2.5 px-2.5' : 'bg-amber-500/10 -mx-2.5 px-2.5'
                    }
                  >
                    {buildDiagnosticUnderlineLine(lineText, lineDiags)}
                  </div>
                );
              })}
              <div className="text-transparent">{' '}</div>
            </div>
          )}

          {/* Syntax Highlight Layer */}
          <pre
            ref={preRef}
            onScroll={readOnly ? syncFromPre : undefined}
            style={{ tabSize: 2 }}
            aria-hidden={!readOnly}
            className={`m-0 h-full w-full overflow-auto p-2.5 font-mono whitespace-pre ${textMetrics} ${
              readOnly ? 'select-text' : 'pointer-events-none select-none'
            }`}
          >
            {tokens.map((tok, i) => (
              <span key={i} className={TOKEN_COLORS[tok.type]}>
                {tok.text}
              </span>
            ))}
            {'\n'}
          </pre>

          {/* Editable Textarea */}
          {!readOnly && (
            <textarea
              ref={textareaRef}
              value={value}
              onChange={(e) => {
                const nextVal = e.target.value;
                const nextCaret = e.target.selectionStart || 0;
                onChange?.(nextVal);
                setCursorPos(getLineColFromOffset(nextVal, nextCaret));
                updateCompletionPopup(nextVal, nextCaret, false);
              }}
              onKeyDown={handleEditorKeyDown}
              onScroll={() => {
                syncFromTextarea();
                if (completion) setCompletion(null);
              }}
              onClick={(e) => {
                updateCursor(e.currentTarget);
                if (completion) setCompletion(null);
              }}
              onKeyUp={(e) => {
                if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key)) {
                  updateCursor(e.currentTarget);
                }
              }}
              onBlur={() => {
                window.setTimeout(() => setCompletion(null), 120);
              }}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              wrap="off"
              style={{ tabSize: 2 }}
              className={`absolute inset-0 h-full w-full resize-none overflow-auto bg-transparent p-2.5 font-mono whitespace-pre text-transparent caret-sky-400 selection:bg-sky-500/30 focus:outline-none ${textMetrics}`}
            />
          )}

          {/* Grounded Verilog-2001 Autocomplete Popup */}
          {!readOnly && completion && completion.items.length > 0 && (
            <div
              role="listbox"
              aria-label="Verilog autocomplete suggestions"
              style={{
                top: `${completionPos.top}px`,
                left: `min(${completionPos.left}px, calc(100% - 220px))`,
                transform: completionPos.flipUp ? 'translateY(-100%)' : undefined,
              }}
              className="absolute z-30 w-[236px] max-h-48 overflow-y-auto rounded border border-slate-700 bg-[#0B1221]/95 shadow-xl backdrop-blur-sm divide-y divide-slate-800/70"
            >
              {completion.items.map((item, idx) => {
                const badge = COMPLETION_BADGE_STYLES[item.kind];
                const active = idx === completionIdx;
                return (
                  <button
                    key={`${item.kind}:${item.label}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applyCompletion(item);
                    }}
                    className={`w-full flex items-center gap-1.5 px-2 py-1 text-left transition-colors ${
                      active ? 'bg-sky-600/30 text-white' : 'text-slate-200 hover:bg-slate-800/70'
                    }`}
                  >
                    <span
                      className={`text-[8.5px] font-mono font-semibold px-1 py-0.5 rounded border shrink-0 leading-none ${badge.cls}`}
                    >
                      {badge.tag}
                    </span>
                    <span className="font-mono text-[11px] font-medium truncate flex-1 min-w-0">
                      {item.label}
                    </span>
                    <span className="text-[9.5px] text-slate-400 truncate max-w-[82px] shrink-0">
                      {item.detail}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Live Syntax Diagnostic Status Bar & Clickable Problems Panel */}
      {showDiagnostics && (
        <div className="shrink-0 border-t border-slate-800 bg-[#0B1120]">
          <div className="flex items-center justify-between gap-2 px-2.5 py-1 text-[10.5px] font-mono">
            <button
              type="button"
              disabled={diagnostics.length === 0}
              onClick={() => setProblemsExpanded((prev) => !prev)}
              className={`inline-flex items-center gap-2 min-w-0 ${
                diagnostics.length > 0 ? 'cursor-pointer hover:text-slate-100' : 'cursor-default'
              }`}
            >
              {errorCount === 0 && warningCount === 0 ? (
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  <span>No syntax errors</span>
                </span>
              ) : (
                <>
                  {errorCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-rose-400 font-semibold">
                      <XCircle className="w-3 h-3 shrink-0" />
                      <span>
                        {errorCount} {errorCount === 1 ? 'error' : 'errors'}
                      </span>
                    </span>
                  )}
                  {warningCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-amber-400 font-medium">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      <span>
                        {warningCount} {warningCount === 1 ? 'warning' : 'warnings'}
                      </span>
                    </span>
                  )}
                  {problemsExpanded ? (
                    <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronUp className="w-3 h-3 text-slate-400 shrink-0" />
                  )}
                </>
              )}
            </button>

            <div className="flex items-center gap-2 shrink-0">
              {!readOnly && enableAiEdit && (
                <button
                  type="button"
                  onClick={openAiInlineBar}
                  title="Open grounded Verilog-2001 AI inline editor (Ctrl+K)"
                  className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-300 hover:bg-sky-500/25 transition-colors"
                >
                  <Sparkles className="w-2.5 h-2.5" />
                  <span>AI Edit</span>
                </button>
              )}
              {errorCount > 0 && unsavedErrorMessage && (
                <span className="text-rose-300/90 font-medium hidden sm:inline">
                  {unsavedErrorMessage}
                </span>
              )}
              <span className="text-slate-500 shrink-0 tabular-nums">
                {!readOnly ? `Ln ${cursorPos.line}, Col ${cursorPos.col}` : `${lines.length} ln`}
              </span>
            </div>
          </div>

          {problemsExpanded && diagnostics.length > 0 && (
            <div
              className={`border-t border-slate-800/80 bg-[#080E1A] overflow-y-auto divide-y divide-slate-800/60 ${
                fontSize === 'md' ? 'max-h-40' : 'max-h-24'
              }`}
            >
              {diagnostics.map((d, idx) => (
                <button
                  key={`${d.line}:${d.column}:${d.code}:${idx}`}
                  type="button"
                  onClick={() => jumpToDiagnostic(d)}
                  className="w-full flex items-start gap-2 px-2.5 py-1.5 text-left hover:bg-slate-800/60 transition-colors"
                >
                  {d.severity === 'error' ? (
                    <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  )}
                  <span className="font-mono text-[10.5px] leading-snug text-slate-200 flex-1 min-w-0 break-words">
                    {d.message}
                  </span>
                  <span className="font-mono text-[10px] text-slate-400 shrink-0 tabular-nums whitespace-nowrap">
                    Ln {d.line}, Col {d.column}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
