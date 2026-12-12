import React, { useMemo, useRef } from 'react';

interface VerilogCodeEditorProps {
  value: string;
  onChange?: (next: string) => void;
  readOnly?: boolean;
  className?: string;
  heightClassName?: string;
  fontSize?: 'sm' | 'md';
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

export const VerilogCodeEditor: React.FC<VerilogCodeEditorProps> = ({
  value,
  onChange,
  readOnly = false,
  className = '',
  heightClassName = 'h-56',
  fontSize = 'sm',
}) => {
  const gutterRef = useRef<HTMLDivElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const lines = useMemo(() => value.split('\n'), [value]);
  const tokens = useMemo(() => tokenizeVerilog(value), [value]);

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
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  };

  const syncFromPre = () => {
    const pre = preRef.current;
    if (!pre || !gutterRef.current) return;
    gutterRef.current.scrollTop = pre.scrollTop;
  };

  return (
    <div
      className={`flex overflow-hidden rounded border border-[#1E293B] bg-[#0F172A] ${heightClassName} ${className}`}
    >
      {/* Line Numbers Gutter */}
      <div
        ref={gutterRef}
        aria-hidden="true"
        className={`w-10 shrink-0 overflow-hidden select-none border-r border-slate-800/90 bg-[#0B1120] py-2.5 pr-2 text-right font-mono text-slate-500 tabular-nums ${textMetrics}`}
      >
        {lines.map((_, idx) => (
          <div key={idx}>{idx + 1}</div>
        ))}
      </div>

      {/* Synchronized Highlighted Layer + Optional Editable Textarea */}
      <div className="relative flex-1 min-w-0 overflow-hidden">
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

        {!readOnly && (
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => onChange?.(e.target.value)}
            onScroll={syncFromTextarea}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            wrap="off"
            style={{ tabSize: 2 }}
            className={`absolute inset-0 h-full w-full resize-none overflow-auto bg-transparent p-2.5 font-mono whitespace-pre text-transparent caret-sky-400 selection:bg-sky-500/30 focus:outline-none ${textMetrics}`}
          />
        )}
      </div>
    </div>
  );
};
