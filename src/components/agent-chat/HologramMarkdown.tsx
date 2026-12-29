import React, { useState } from 'react';
import { Check, CheckSquare, Copy, Square } from 'lucide-react';
import { copyToClipboard } from '../../services/api';

function highlightCodeLine(line: string): React.ReactNode[] {
  const tokenRegex =
    /(\/\/.*$|#.*$|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\b(?:const|let|var|function|return|import|export|from|async|await|if|else|for|while|class|interface|type|try|catch|new|true|false|null|undefined|SELECT|FROM|WHERE|INSERT|UPDATE|DELETE|CREATE|TABLE|def|print|return|in)\b|\b\d+(?:\.\d+)?\b)/g;

  const nodes: React.ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > last) {
      nodes.push(line.slice(last, match.index));
    }
    const token = match[0];
    if (token.startsWith('//') || token.startsWith('#')) {
      nodes.push(
        <span key={idx++} className="text-slate-500 italic">
          {token}
        </span>
      );
    } else if (
      token.startsWith('"') ||
      token.startsWith("'") ||
      token.startsWith('`')
    ) {
      nodes.push(
        <span key={idx++} className="text-emerald-300">
          {token}
        </span>
      );
    } else if (/^\d/.test(token)) {
      nodes.push(
        <span key={idx++} className="text-amber-300">
          {token}
        </span>
      );
    } else {
      nodes.push(
        <span key={idx++} className="text-sky-300 font-medium">
          {token}
        </span>
      );
    }
    last = match.index + token.length;
  }

  if (last < line.length) {
    nodes.push(line.slice(last));
  }
  return nodes;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyToClipboard(code);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-xl border border-cyan-400/25 bg-[#040712]/95">
      <div className="flex items-center justify-between border-b border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[11px]">
        <span className="font-mono text-cyan-300/90 uppercase">
          {language || 'code'}
        </span>
        <button
          type="button"
          onClick={() => {
            void handleCopy();
          }}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-slate-300 transition-colors hover:bg-white/[0.08] hover:text-white"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-300" />
              <span className="text-emerald-300">Nusxalandi</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Kodni nusxalash</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[12px] leading-relaxed text-slate-200">
        <code>
          {code.split('\n').map((line, i) => (
            <div key={i}>{highlightCodeLine(line)}</div>
          ))}
        </code>
      </pre>
    </div>
  );
}

function renderInline(text: string): React.ReactNode[] {
  const regex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  const parts: React.ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) {
      parts.push(text.slice(last, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key++} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={key++} className="italic text-slate-100">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key++}
          className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[12px] text-cyan-200 ring-1 ring-cyan-400/25"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    last = match.index + token.length;
  }

  if (last < text.length) {
    parts.push(text.slice(last));
  }
  return parts;
}

function parseTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

export const HologramMarkdown: React.FC<{ text: string }> = ({ text }) => {
  const lines = text.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    const fence = trimmed.match(/^```([\w+-]*)$/);
    if (fence) {
      const lang = fence[1] || '';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // consume closing fence
      blocks.push(
        <CodeBlock key={`code-${key++}`} language={lang} code={codeLines.join('\n')} />
      );
      continue;
    }

    // Markdown table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\|?[\s:-]+\|[\s|:-]+\|?$/.test(lines[i + 1].trim())
    ) {
      const headers = parseTableCells(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(parseTableCells(lines[i]));
        i++;
      }
      blocks.push(
        <div
          key={`tbl-${key++}`}
          className="my-2.5 overflow-x-auto rounded-xl border border-cyan-400/20 bg-[#050916]/80"
        >
          <table className="w-full border-collapse text-left text-[12px]">
            <thead>
              <tr className="border-b border-white/[0.1] bg-cyan-500/[0.08]">
                {headers.map((h, hi) => (
                  <th
                    key={hi}
                    className="px-3 py-2 font-semibold text-cyan-200 whitespace-nowrap"
                  >
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {rows.map((row, ri) => (
                <tr key={ri} className="hover:bg-white/[0.03]">
                  {row.map((cell, ci) => (
                    <td
                      key={ci}
                      className="px-3 py-2 text-slate-200 tabular-nums"
                    >
                      {renderInline(cell)}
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

    // Headings
    const heading = trimmed.match(/^#{1,4}\s+(.+)$/);
    if (heading) {
      blocks.push(
        <h4
          key={`h-${key++}`}
          className="mt-3 mb-1 font-display text-[13.5px] font-semibold tracking-tight text-cyan-200 first:mt-0"
        >
          {renderInline(heading[1])}
        </h4>
      );
      i++;
      continue;
    }

    // Checklists (- [x] / - [ ])
    if (/^[-*]\s+\[[ xX]\]\s+/.test(trimmed)) {
      const checks: Array<{ done: boolean; content: string }> = [];
      while (i < lines.length) {
        const m = lines[i].trim().match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
        if (!m) break;
        checks.push({ done: m[1].toLowerCase() === 'x', content: m[2] });
        i++;
      }
      blocks.push(
        <ul key={`chk-${key++}`} className="my-2 space-y-1.5 text-[13.5px]">
          {checks.map((item, ci) => (
            <li key={ci} className="flex items-start gap-2 text-slate-100">
              {item.done ? (
                <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
              ) : (
                <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
              )}
              <span className="min-w-0 flex-1">{renderInline(item.content)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Bullet list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const m = lines[i].trim().match(/^[-*•]\s+(.+)$/);
        if (!m) break;
        items.push(m[1]);
        i++;
      }
      blocks.push(
        <ul
          key={`ul-${key++}`}
          className="my-2 space-y-1.5 pl-1 text-[13.5px] leading-relaxed text-slate-100"
        >
          {items.map((it, li) => (
            <li key={li} className="flex items-start gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400" />
              <span className="min-w-0 flex-1">{renderInline(it)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const m = lines[i].trim().match(/^\d+[.)]\s+(.+)$/);
        if (!m) break;
        items.push(m[1]);
        i++;
      }
      blocks.push(
        <ol
          key={`ol-${key++}`}
          className="my-2 list-decimal space-y-1.5 pl-5 text-[13.5px] leading-relaxed text-slate-100"
        >
          {items.map((it, li) => (
            <li key={li} className="marker:text-cyan-300">
              {renderInline(it)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph
    blocks.push(
      <p
        key={`p-${key++}`}
        className="my-1.5 text-[13.5px] leading-relaxed text-slate-100 first:mt-0 last:mb-0"
      >
        {renderInline(trimmed)}
      </p>
    );
    i++;
  }

  return <div className="space-y-0.5">{blocks}</div>;
};
