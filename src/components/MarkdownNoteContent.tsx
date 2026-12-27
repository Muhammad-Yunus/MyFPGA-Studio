import React from 'react';

interface MarkdownNoteContentProps {
  markdown: string;
  compact?: boolean;
}

function isSafeUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

/**
 * Pure React inline Markdown parser (no dangerouslySetInnerHTML).
 * Supports bold, italic, bold+italic, strikethrough, inline code, and safe links.
 */
function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex =
    /(`[^`\n]+`|\[[^\]]+\]\([^)\s]+\)|\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*\n]+\*|_[^_\n]+_)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-amber-900/10 px-1 py-0.5 font-mono text-[0.9em] text-amber-950"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      if (linkMatch && isSafeUrl(linkMatch[2])) {
        nodes.push(
          <a
            key={key}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            className="text-[#007B80] underline decoration-[#00979D]/50 hover:text-[#005a5e]"
          >
            {renderInline(linkMatch[1], key)}
          </a>
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith('***') && token.endsWith('***')) {
      nodes.push(
        <strong key={key} className="font-bold">
          <em className="italic">{token.slice(3, -3)}</em>
        </strong>
      );
    } else if (
      (token.startsWith('**') && token.endsWith('**')) ||
      (token.startsWith('__') && token.endsWith('__'))
    ) {
      nodes.push(
        <strong key={key} className="font-bold text-slate-900">
          {renderInline(token.slice(2, -2), key)}
        </strong>
      );
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push(
        <del key={key} className="line-through opacity-75">
          {renderInline(token.slice(2, -2), key)}
        </del>
      );
    } else if (
      (token.startsWith('*') && token.endsWith('*')) ||
      (token.startsWith('_') && token.endsWith('_'))
    ) {
      nodes.push(
        <em key={key} className="italic">
          {renderInline(token.slice(1, -1), key)}
        </em>
      );
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

interface ListItemNode {
  indent: number;
  ordered: boolean;
  text: string;
  checked?: boolean;
  children: ListItemNode[];
}

const LIST_LINE_RE = /^(\s*)(?:([-*+])|(\d+)\.)\s+(.*)$/;

function buildListTree(lines: string[]): ListItemNode[] {
  const roots: ListItemNode[] = [];
  const stack: ListItemNode[] = [];

  for (const raw of lines) {
    const m = raw.match(LIST_LINE_RE);
    if (!m) continue;
    const indentStr = m[1].replace(/\t/g, '  ');
    const indent = indentStr.length;
    const ordered = Boolean(m[3]);
    let text = m[4];
    let checked: boolean | undefined;
    const taskMatch = text.match(/^\[([ xX])\]\s+(.*)$/);
    if (taskMatch) {
      checked = taskMatch[1].toLowerCase() === 'x';
      text = taskMatch[2];
    }

    const item: ListItemNode = { indent, ordered, text, checked, children: [] };
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(item);
    } else {
      stack[stack.length - 1].children.push(item);
    }
    stack.push(item);
  }

  return roots;
}

function renderListTree(
  items: ListItemNode[],
  keyPrefix: string,
  depth = 0
): React.ReactNode {
  if (items.length === 0) return null;
  const ordered = items[0].ordered;
  const ListTag = ordered ? 'ol' : 'ul';
  const markerClass = ordered
    ? depth === 0
      ? 'list-decimal'
      : depth === 1
      ? 'list-[lower-alpha]'
      : 'list-[lower-roman]'
    : depth === 0
    ? 'list-disc'
    : 'list-[circle]';

  return (
    <ListTag
      key={`${keyPrefix}-list-${depth}`}
      className={`${markerClass} ${depth === 0 ? 'pl-5 my-1' : 'pl-4 mt-0.5'} space-y-0.5`}
    >
      {items.map((item, i) => {
        const itemKey = `${keyPrefix}-${depth}-${i}`;
        return (
          <li key={itemKey} className="leading-snug">
            {item.checked !== undefined ? (
              <span className="inline-flex items-start gap-1.5">
                <input
                  type="checkbox"
                  checked={item.checked}
                  readOnly
                  className="mt-1 h-3 w-3 accent-[#00979D] pointer-events-none"
                />
                <span className={item.checked ? 'line-through opacity-65' : ''}>
                  {renderInline(item.text, itemKey)}
                </span>
              </span>
            ) : (
              renderInline(item.text, itemKey)
            )}
            {item.children.length > 0 && renderListTree(item.children, itemKey, depth + 1)}
          </li>
        );
      })}
    </ListTag>
  );
}

/**
 * Lightweight, XSS-safe Markdown renderer tailored for Icestudio `basic.info` schematic notes.
 */
export const MarkdownNoteContent: React.FC<MarkdownNoteContentProps> = ({
  markdown,
  compact = false,
}) => {
  const normalized = (markdown || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return (
      <p className="text-[12px] italic text-amber-900/50">
        Empty Markdown note. Double-click to add documentation…
      </p>
    );
  }

  const lines = normalized.split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Blank line separator
    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      elements.push(
        <pre
          key={`code-${i}`}
          className="my-1.5 overflow-x-auto rounded border border-amber-900/15 bg-slate-900/95 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-slate-100"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // Heading (# .. ######)
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = renderInline(headingMatch[2], `h-${i}`);
      const sizeClass =
        level === 1
          ? compact
            ? 'text-[14px] font-bold mt-1 mb-1 pb-0.5 border-b border-amber-900/15'
            : 'text-[18px] font-bold mt-0.5 mb-1.5 pb-1 border-b border-amber-900/15'
          : level === 2
          ? compact
            ? 'text-[13px] font-bold mt-1.5 mb-0.5'
            : 'text-[15px] font-bold mt-2.5 mb-1'
          : level === 3
          ? compact
            ? 'text-[12px] font-semibold mt-1 mb-0.5'
            : 'text-[13px] font-semibold mt-2 mb-0.5'
          : 'text-[12px] font-semibold mt-1.5 mb-0.5 uppercase tracking-wide text-amber-950/80';
      elements.push(
        <div key={`h-${i}`} className={`${sizeClass} text-slate-900 leading-tight`}>
          {content}
        </div>
      );
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      elements.push(<hr key={`hr-${i}`} className="my-2 border-amber-900/20" />);
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      elements.push(
        <blockquote
          key={`bq-${i}`}
          className="my-1.5 border-l-2 border-amber-600/60 bg-amber-900/5 pl-2.5 py-1 italic text-slate-700"
        >
          {quoteLines.map((ql, qi) => (
            <div key={`bq-${i}-${qi}`}>{renderInline(ql, `bq-${i}-${qi}`)}</div>
          ))}
        </blockquote>
      );
      continue;
    }

    // Markdown table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\|?[\s:|-]+\|[\s:|-]*\|?$/.test(lines[i + 1].trim())
    ) {
      const parseRow = (row: string) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parseRow(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        bodyRows.push(parseRow(lines[i]));
        i++;
      }
      elements.push(
        <div key={`tbl-${i}`} className="my-1.5 overflow-x-auto">
          <table className="w-full border-collapse text-[11.5px]">
            <thead>
              <tr className="border-b border-amber-900/25 bg-amber-900/5">
                {headers.map((h, hi) => (
                  <th key={hi} className="px-2 py-1 text-left font-semibold text-slate-800">
                    {renderInline(h, `th-${i}-${hi}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bodyRows.map((row, ri) => (
                <tr key={ri} className="border-b border-amber-900/10">
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-2 py-1 text-slate-700">
                      {renderInline(cell, `td-${i}-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Nested unordered / ordered list block
    if (LIST_LINE_RE.test(line)) {
      const startIdx = i;
      const listLines: string[] = [];
      while (i < lines.length && LIST_LINE_RE.test(lines[i])) {
        listLines.push(lines[i]);
        i++;
      }
      // Split consecutive top-level ordered vs unordered list switches cleanly
      const tree = buildListTree(listLines);
      let chunk: ListItemNode[] = [];
      let chunkOrdered: boolean | null = null;
      let chunkIdx = 0;
      const flushChunk = () => {
        if (chunk.length > 0) {
          elements.push(renderListTree(chunk, `list-${startIdx}-${chunkIdx++}`));
          chunk = [];
        }
      };
      for (const item of tree) {
        if (chunkOrdered !== null && item.ordered !== chunkOrdered) {
          flushChunk();
        }
        chunkOrdered = item.ordered;
        chunk.push(item);
      }
      flushChunk();
      continue;
    }

    // Paragraph (supports hard line breaks & trailing two-space breaks)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('>') &&
      !LIST_LINE_RE.test(lines[i]) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trimEnd());
      i++;
    }
    elements.push(
      <p key={`p-${i}`} className="my-1 leading-relaxed">
        {paraLines.map((pl, pi) => (
          <React.Fragment key={`pl-${i}-${pi}`}>
            {pi > 0 && <br />}
            {renderInline(pl.trimEnd(), `p-${i}-${pi}`)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return (
    <div
      className={`${
        compact ? 'text-[11.5px]' : 'text-[12.5px]'
      } text-slate-800 select-text break-words space-y-0.5`}
    >
      {elements}
    </div>
  );
};
