import React from 'react';
import katex from 'katex';

/** Normalize common OCR control-character damage without rewriting ordinary prose. */
export function normalizeOcrMath(input: string): string {
  return input
    // Some providers double-escape LaTeX commands before returning Markdown.
    // Collapse exactly one duplicate slash, never a row break or a longer run.
    .replace(/(?<!\\)\\\\(?=[A-Za-z,;!])/g, '\\')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '\\')
    .replace(/\\\[\s*([\s\S]*?)\s*\\\]/g, '\n$$\n$1\n$$\n')
    .replace(/\\\((.*?)\\\)/g, '$$$1$$');
}

function renderMath(text: string, displayMode: boolean, key: string): React.ReactNode {
  const html = katex.renderToString(text, { displayMode, throwOnError: false, strict: 'warn', trust: false, output: 'htmlAndMathml' });
  return <span key={key} className={displayMode ? 'block overflow-x-auto py-1' : 'inline-block max-w-full overflow-x-auto align-middle'} dangerouslySetInnerHTML={{ __html: html }} />;
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const pattern = /\$\$([\s\S]+?)\$\$|\$([^$\n]+)\$/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const displayMode = match[1] !== undefined;
    const expression = match[1] ?? match[2];
    parts.push(renderMath(expression, displayMode, `${keyPrefix}-${index++}`));
    last = pattern.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** Text renderer for OCR and generated notes with safe KaTeX mathematical typesetting. */
export const MathText: React.FC<{ children: string; className?: string }> = ({ children, className }) => {
  const normalized = normalizeOcrMath(children || '');
  const blocks = normalized.split(/\n\s*\$\$\s*\n/);
  return (
    <div className={className}>
      {blocks.map((block, index) => {
        if (index % 2 === 1) return <div key={index} className="my-3 overflow-x-auto rounded-lg border border-cyan-500/20 bg-slate-900/80 p-3 text-cyan-100">{renderMath(block.replace(/\n\s*\$\$\s*$/, ''), true, `block-${index}`)}</div>;
        return block.split('\n').map((line, lineIndex) => <div key={`${index}-${lineIndex}`} className="min-h-[1em]">{renderInline(line, `${index}-${lineIndex}`)}</div>);
      })}
    </div>
  );
};
