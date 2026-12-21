import React, { useState, useMemo } from 'react';
import { Check, Copy } from 'lucide-react';

interface MarkdownViewProps {
  content: string;
}

export const MarkdownView: React.FC<MarkdownViewProps> = React.memo(({ content }) => {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  const copyToClipboard = (text: string, index: number) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  // Parse blocks: code blocks vs standard text blocks
  const parseBlocks = (text: string) => {
    const blocks: Array<{ type: 'code' | 'table' | 'text'; content: string; language?: string }> = [];
    const lines = text.split('\n');
    let inCode = false;
    let codeLang = '';
    let codeBuffer: string[] = [];
    let textBuffer: string[] = [];
    let inTable = false;
    let tableBuffer: string[] = [];

    const flushText = () => {
      if (textBuffer.length > 0) {
        blocks.push({ type: 'text', content: textBuffer.join('\n') });
        textBuffer = [];
      }
    };

    const flushTable = () => {
      if (tableBuffer.length > 0) {
        blocks.push({ type: 'table', content: tableBuffer.join('\n') });
        tableBuffer = [];
        inTable = false;
      }
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // Code block start/end
      if (line.trim().startsWith('```')) {
        if (!inCode) {
          flushText();
          flushTable();
          inCode = true;
          codeLang = line.trim().slice(3).trim();
          codeBuffer = [];
        } else {
          inCode = false;
          blocks.push({
            type: 'code',
            content: codeBuffer.join('\n'),
            language: codeLang || 'code',
          });
          codeBuffer = [];
          codeLang = '';
        }
        continue;
      }

      if (inCode) {
        codeBuffer.push(line);
        continue;
      }

      // Check if table row
      if (line.trim().startsWith('|') && line.trim().endsWith('|')) {
        flushText();
        inTable = true;
        tableBuffer.push(line);
        continue;
      } else if (inTable) {
        flushTable();
      }

      textBuffer.push(line);
    }

    if (inCode) {
      blocks.push({
        type: 'code',
        content: codeBuffer.join('\n'),
        language: codeLang || 'code',
      });
    }

    flushTable();
    flushText();

    return blocks;
  };

  const renderInline = (str: string): React.ReactNode => {
    // Process markdown links [text](url)
    const linkRegex = /\[([^\]]+)\]\(([^)]+)\)/g;
    const parts: React.ReactNode[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = linkRegex.exec(str)) !== null) {
      if (match.index > lastIndex) {
        parts.push(renderTextDecorations(str.substring(lastIndex, match.index)));
      }
      const label = match[1];
      const href = match[2].trim();
      const isSafeHref = /^(https?:\/\/|mailto:)/i.test(href);
      parts.push(
        isSafeHref ? (
          <a
            key={`link-${match.index}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-violet-400 hover:text-violet-300 underline underline-offset-2 transition-colors inline-flex items-center gap-0.5"
          >
            {label}
          </a>
        ) : (
          <span key={`link-${match.index}`} className="text-neutral-300">
            {label}
          </span>
        )
      );
      lastIndex = linkRegex.lastIndex;
    }

    if (lastIndex < str.length) {
      parts.push(renderTextDecorations(str.substring(lastIndex)));
    }

    return parts.length === 0 ? str : parts;
  };

  const renderTextDecorations = (str: string): React.ReactNode => {
    // Split on inline code `...`
    const codeParts = str.split(/(`[^`]+`)/g);
    return codeParts.map((segment, idx) => {
      if (segment.startsWith('`') && segment.endsWith('`') && segment.length >= 2) {
        return (
          <code
            key={`inline-code-${idx}`}
            className="px-1.5 py-0.5 rounded text-xs font-mono bg-violet-500/10 text-violet-300 border border-violet-500/20"
          >
            {segment.slice(1, -1)}
          </code>
        );
      }

      // Handle bold **text** or __text__
      const boldParts = segment.split(/(\*\*[^*]+\*\*|__[^_]+__)/g);
      return boldParts.map((bSegment, bIdx) => {
        if (
          (bSegment.startsWith('**') && bSegment.endsWith('**')) ||
          (bSegment.startsWith('__') && bSegment.endsWith('__'))
        ) {
          const boldText = bSegment.slice(2, -2);
          return (
            <strong key={`bold-${idx}-${bIdx}`} className="font-semibold text-neutral-100 dark:text-neutral-100">
              {boldText}
            </strong>
          );
        }

        // Handle italic *text* or _text_
        const italicParts = bSegment.split(/(\*[^*]+\*|_[^_]+_)/g);
        return italicParts.map((iSegment, iIdx) => {
          if (
            (iSegment.startsWith('*') && iSegment.endsWith('*')) ||
            (iSegment.startsWith('_') && iSegment.endsWith('_'))
          ) {
            return (
              <em key={`italic-${idx}-${bIdx}-${iIdx}`} className="italic text-neutral-200">
                {iSegment.slice(1, -1)}
              </em>
            );
          }
          return iSegment;
        });
      });
    });
  };

  const renderParagraph = (text: string, pIdx: number) => {
    const lines = text.split('\n');
    return lines.map((line, lIdx) => {
      const trimmed = line.trim();

      // Heading 1
      if (trimmed.startsWith('# ')) {
        return (
          <h2 key={`${pIdx}-${lIdx}`} className="text-xl font-bold tracking-tight text-neutral-100 mt-4 mb-2">
            {renderInline(trimmed.slice(2))}
          </h2>
        );
      }
      // Heading 2
      if (trimmed.startsWith('## ')) {
        return (
          <h3 key={`${pIdx}-${lIdx}`} className="text-lg font-bold tracking-tight text-neutral-100 mt-3 mb-1.5">
            {renderInline(trimmed.slice(3))}
          </h3>
        );
      }
      // Heading 3
      if (trimmed.startsWith('### ')) {
        return (
          <h4 key={`${pIdx}-${lIdx}`} className="text-base font-semibold text-neutral-200 mt-2.5 mb-1">
            {renderInline(trimmed.slice(4))}
          </h4>
        );
      }
      // Blockquote
      if (trimmed.startsWith('> ')) {
        return (
          <blockquote
            key={`${pIdx}-${lIdx}`}
            className="border-l border-violet-500/50 pl-3 py-1 my-2 text-neutral-300 bg-neutral-900/40 rounded-r text-sm italic"
          >
            {renderInline(trimmed.slice(2))}
          </blockquote>
        );
      }
      // Unordered list item
      if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        return (
          <li key={`${pIdx}-${lIdx}`} className="ml-4 list-disc text-neutral-300 text-sm leading-relaxed my-0.5">
            {renderInline(trimmed.slice(2))}
          </li>
        );
      }
      // Ordered list item
      const numMatch = trimmed.match(/^(\d+)\.\s+(.*)$/);
      if (numMatch) {
        return (
          <li key={`${pIdx}-${lIdx}`} className="ml-4 list-decimal text-neutral-300 text-sm leading-relaxed my-0.5">
            {renderInline(numMatch[2])}
          </li>
        );
      }

      // Empty line
      if (trimmed === '') {
        return <div key={`${pIdx}-${lIdx}`} className="h-2" />;
      }

      // Normal paragraph
      return (
        <p key={`${pIdx}-${lIdx}`} className="text-neutral-200 text-sm leading-relaxed my-1">
          {renderInline(line)}
        </p>
      );
    });
  };

  const renderTable = (content: string, tIdx: number) => {
    const rawLines = content.trim().split('\n').filter((l) => l.trim().length > 0);
    if (rawLines.length === 0) return null;

    const parseCells = (line: string) =>
      line
        .split('|')
        .map((cell) => cell.trim())
        .filter((_, i, arr) => i > 0 && i < arr.length - 1);

    const headerCells = parseCells(rawLines[0]);
    const bodyLines = rawLines.slice(1).filter((l) => !l.includes('---'));

    return (
      <div key={`table-${tIdx}`} className="overflow-x-auto my-3 border border-neutral-800 rounded-lg">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="bg-neutral-900/80 text-neutral-300 border-b border-neutral-800">
            <tr>
              {headerCells.map((head, i) => (
                <th key={i} className="px-3 py-2 font-semibold">
                  {renderInline(head)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-800/60 text-neutral-200">
            {bodyLines.map((row, rIdx) => {
              const cells = parseCells(row);
              return (
                <tr key={rIdx} className="hover:bg-neutral-900/30 transition-colors">
                  {cells.map((cell, cIdx) => (
                    <td key={cIdx} className="px-3 py-2">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  const blocks = useMemo(() => parseBlocks(content), [content]);

  return (
    <div className="space-y-1">
      {blocks.map((block, idx) => {
        if (block.type === 'code') {
          return (
            <div
              key={`code-${idx}`}
              className="my-3 rounded-lg overflow-hidden border border-neutral-800/80 bg-neutral-950/90 shadow-sm"
            >
              <div className="flex items-center justify-between px-3.5 py-1.5 bg-neutral-900/90 border-b border-neutral-800 text-xs text-neutral-400 font-mono">
                <span className="uppercase tracking-wider text-[11px] text-violet-400 font-semibold">
                  {block.language || 'code'}
                </span>
                <button
                  onClick={() => copyToClipboard(block.content, idx)}
                  className="flex items-center gap-1.5 px-2 py-0.5 rounded text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800 transition-colors"
                >
                  {copiedIndex === idx ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-[11px] text-emerald-400 font-medium">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span className="text-[11px]">Copy</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3.5 overflow-x-auto text-xs font-mono text-neutral-200 leading-relaxed">
                <code>{block.content}</code>
              </pre>
            </div>
          );
        }

        if (block.type === 'table') {
          return renderTable(block.content, idx);
        }

        return <div key={`text-${idx}`}>{renderParagraph(block.content, idx)}</div>;
      })}
    </div>
  );
});
