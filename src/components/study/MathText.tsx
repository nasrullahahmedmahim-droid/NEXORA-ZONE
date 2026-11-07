import React from 'react';

/** Normalize common OCR control-character damage without rewriting ordinary prose. */
export function normalizeOcrMath(input: string): string {
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '\\')
    .replace(/\\s?qrt\s*\{/g, '\\sqrt{')
    .replace(/\\s?in\s/g, '\\sin ')
    .replace(/\\p\s*\{/g, '\\pi_{')
    .replace(/\\f\s*\{/g, '\\frac{')
    .replace(/\\\s*=/g, '=')
    .replace(/\\\s+/g, '\\')
    .replace(/\s{2,}/g, ' ')
    .replace(/\\\[\s*([\s\S]*?)\s*\\\]/g, '\n$$\n$1\n$$\n')
    .replace(/\\\((.*?)\\\)/g, '$$$1$$');
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const pattern = /\$\$([\s\S]+?)\$\$|\$([^$\n]+)\$/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const expression = match[1] || match[2];
    parts.push(<code key={`${keyPrefix}-${index++}`} className="px-1 rounded bg-slate-800 text-cyan-100 font-mono whitespace-pre-wrap">{expression}</code>);
    last = pattern.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** Safe text renderer for OCR and generated notes. Math stays legible as normalized notation. */
export const MathText: React.FC<{ children: string; className?: string }> = ({ children, className }) => {
  const normalized = normalizeOcrMath(children || '');
  const blocks = normalized.split(/\n\s*\$\$\s*\n/);
  return (
    <div className={className}>
      {blocks.map((block, index) => {
        if (index % 2 === 1) return <div key={index} className="my-3 overflow-x-auto rounded-lg border border-cyan-500/20 bg-slate-900/80 p-3 font-mono text-cyan-100 whitespace-pre-wrap">{block.replace(/\n\s*\$\$\s*$/, '')}</div>;
        return block.split('\n').map((line, lineIndex) => <div key={`${index}-${lineIndex}`} className="min-h-[1em]">{renderInline(line, `${index}-${lineIndex}`)}</div>);
      })}
    </div>
  );
};
