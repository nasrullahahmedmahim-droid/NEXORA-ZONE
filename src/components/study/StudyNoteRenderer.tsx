import React from 'react';
import { MathText } from './MathText';

const inlineMarkdown = (text: string): React.ReactNode[] => {
  const nodes: React.ReactNode[] = [];
  const regex = /\*\*(.+?)\*\*|`([^`]+)`/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = regex.exec(text))) {
    if (match.index > cursor) nodes.push(<MathText key={`txt-${key++}`}>{text.slice(cursor, match.index)}</MathText>);
    nodes.push(match[1]
      ? <strong key={`bold-${key++}`} className="font-bold text-white">{match[1]}</strong>
      : <code key={`code-${key++}`} className="rounded bg-slate-800 px-1 text-cyan-200">{match[2]}</code>);
    cursor = regex.lastIndex;
  }
  if (cursor < text.length) nodes.push(<MathText key={`txt-${key}`}>{text.slice(cursor)}</MathText>);
  return nodes;
};

export const StudyNoteRenderer: React.FC<{ content: string }> = ({ content }) => {
  // Providers sometimes return Markdown with its punctuation escaped or HTML
  // space entities. Normalize those common transport artifacts before parsing.
  const normalized = (content || '')
    .replace(/\\([\\`*{}\[\]()#+\-.!|>_~])/g, '$1')
    .replace(/&#x20;|&#32;|&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\\r\\n|\\n/g, '\n')
    .replace(/\\\r?\n/g, '\n');
  const lines = normalized.replace(/\r/g, '').split('\n');
  const result: React.ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const headers = line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim()));
        i++;
      }
      result.push(
        <div key={`table-${i}`} className="my-4 overflow-x-auto rounded-xl border border-slate-700">
          <table className="min-w-full text-left text-xs">
            <thead className="bg-slate-800 text-cyan-200"><tr>{headers.map((cell, j) => <th key={j} className="px-3 py-2 font-bold">{inlineMarkdown(cell)}</th>)}</tr></thead>
            <tbody>{rows.map((row, ri) => <tr key={ri} className="border-t border-slate-800 even:bg-slate-900/70">{headers.map((_, ci) => <td key={ci} className="px-3 py-2 align-top text-slate-200">{inlineMarkdown(row[ci] || '')}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      const classes = level === 1 ? 'text-xl' : level === 2 ? 'text-lg' : 'text-base';
      result.push(<h2 key={`heading-${i}`} className={`${classes} mt-4 font-bold text-cyan-200`}>{inlineMarkdown(heading[2])}</h2>);
      i++;
      continue;
    }
    const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      result.push(<div key={`list-${i}`} className="ml-4 flex gap-2 py-0.5 text-slate-200"><span className="text-cyan-400">{bullet ? '•' : `${line.match(/^\s*(\d+)/)?.[1]}.`}</span><span>{inlineMarkdown((bullet || numbered)![1])}</span></div>);
      i++;
      continue;
    }
    result.push(<p key={`paragraph-${i}`} className="my-2 leading-relaxed text-slate-200">{inlineMarkdown(line)}</p>);
    i++;
  }
  return <div className="space-y-1">{result}</div>;
};
