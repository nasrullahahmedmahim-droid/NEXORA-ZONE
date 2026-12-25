import React from 'react';
import { MathFormula } from './MathText';
import { studyMathParts } from './studyMathFormatting';

type Formula = { value: string; display: boolean; pending?: boolean };

function renderFormulaTokens(text: string, formulas: Formula[]): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const token = /\uE000(\d+)\uE001/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = token.exec(text))) {
    if (match.index > cursor) nodes.push(text.slice(cursor, match.index));
    const formula = formulas[Number(match[1])];
    if (formula) nodes.push(formula.pending
      ? <span key={'formula-' + match.index} className="text-slate-400">Equation…</span>
      : <MathFormula key={'formula-' + match.index} value={formula.value} display={formula.display} />);
    cursor = token.lastIndex;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

const renderInlineMarkdown = (text: string, formulas: Formula[]): React.ReactNode[] => {
  const nodes: React.ReactNode[] = [];
  const regex = /\*\*(.+?)\*\*|\*([^*\n]+)\*|_([^_\n]+)_|`([^`]+)`/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = regex.exec(text))) {
    if (match.index > cursor) nodes.push(<React.Fragment key={'txt-' + key++}>{renderFormulaTokens(text.slice(cursor, match.index), formulas)}</React.Fragment>);
    nodes.push(match[1]
      ? <strong key={`bold-${key++}`} className="font-bold text-white">{renderFormulaTokens(match[1], formulas)}</strong>
      : match[2] || match[3]
        ? <em key={`italic-${key++}`} className="italic">{renderFormulaTokens(match[2] || match[3], formulas)}</em>
        : <code key={`code-${key++}`} className="rounded bg-slate-800 px-1 text-cyan-200">{match[4]}</code>);
    cursor = regex.lastIndex;
  }
  if (cursor < text.length) nodes.push(<React.Fragment key={'txt-' + key}>{renderFormulaTokens(text.slice(cursor), formulas)}</React.Fragment>);
  return nodes;
};

function splitMarkdownTableRow(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let mathDelimiter: 0 | 1 | 2 = 0;
  let inCode = false;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    let slashes = 0;
    for (let cursor = index - 1; cursor >= 0 && line[cursor] === '\\'; cursor--) slashes++;
    const escaped = slashes % 2 === 1;
    if (char === '`' && !escaped && !mathDelimiter) inCode = !inCode;
    if (char === '$' && !escaped && !inCode) {
      const delimiter = line[index + 1] === '$' ? 2 : 1;
      if (mathDelimiter === delimiter) mathDelimiter = 0;
      else if (!mathDelimiter && line.indexOf(delimiter === 2 ? '$$' : '$', index + delimiter) !== -1) mathDelimiter = delimiter;
      cell += '$';
      if (delimiter === 2) { cell += '$'; index++; }
      continue;
    }
    if (char === '|' && !escaped && !inCode && !mathDelimiter) {
      cells.push(cell.trim());
      cell = '';
      continue;
    }
    cell += char;
  }
  cells.push(cell.trim());
  if (cells[0] === '') cells.shift();
  if (cells.at(-1) === '') cells.pop();
  return cells;
}

export const StudyNoteRenderer: React.FC<{ content: string; streaming?: boolean }> = ({ content, streaming = false }) => {
  const formulas: Formula[] = [];
  const normalized = studyMathParts(content || '', streaming).map(part => {
    if (part.kind === 'text') return part.value;
    const index = formulas.push({ value: part.value, display: part.display, pending: part.kind === 'pending' }) - 1;
    const token = '\uE000' + index + '\uE001';
    return part.display ? '\n' + token + '\n' : token;
  }).join('');
  const inlineMarkdown = (text: string) => renderInlineMarkdown(text, formulas);
  const lines = normalized.replace(/\r/g, '').split('\n');
  const result: React.ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const displayToken = line.trim().match(/^\uE000(\d+)\uE001$/);
    if (displayToken && formulas[Number(displayToken[1])]) {
      const formula = formulas[Number(displayToken[1])];
      result.push(<div key={'equation-' + i}>{formula.pending
        ? <span className="my-3 block text-center text-slate-400">Equation…</span>
        : <MathFormula value={formula.value} display />}</div>);
      i++;
      continue;
    }
    if (/^\s*```/.test(line) && !line.trim().match(/^```[\w+-]*\s*$/)) {
      result.push(<pre key={`partial-code-${i}`} className="my-3 max-w-full overflow-x-auto rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs leading-relaxed text-emerald-100"><code>{line.replace(/^\s*```/, '')}</code></pre>);
      i++;
      continue;
    }
    const fence = line.trim().match(/^```([\w+-]*)\s*$/);
    if (fence) {
      const language = fence[1];
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i++]);
      if (i < lines.length) i++;
      result.push(<pre key={`code-block-${i}`} className="my-3 max-w-full overflow-x-auto rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs leading-relaxed text-emerald-100"><code data-language={language || undefined}>{body.join('\n')}</code></pre>);
      continue;
    }
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const headers = splitMarkdownTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(splitMarkdownTableRow(lines[i]));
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
    if (/^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line)) {
      result.push(<hr key={`rule-${i}`} className="my-4 border-slate-700" />);
      i++;
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      const classes = level === 1 ? 'text-xl' : level === 2 ? 'text-lg' : level <= 4 ? 'text-base' : 'text-sm';
      const headingClass = `${classes} mt-4 font-bold text-cyan-200`;
      const children = inlineMarkdown(heading[2]);
      if (level === 1) result.push(<h1 key={`heading-${i}`} className={headingClass}>{children}</h1>);
      else if (level === 2) result.push(<h2 key={`heading-${i}`} className={headingClass}>{children}</h2>);
      else if (level === 3) result.push(<h3 key={`heading-${i}`} className={headingClass}>{children}</h3>);
      else if (level === 4) result.push(<h4 key={`heading-${i}`} className={headingClass}>{children}</h4>);
      else if (level === 5) result.push(<h5 key={`heading-${i}`} className={headingClass}>{children}</h5>);
      else result.push(<h6 key={`heading-${i}`} className={headingClass}>{children}</h6>);
      i++;
      continue;
    }
    const quote = line.match(/^\s*>\s?(.*)$/);
    if (quote) {
      result.push(<blockquote key={`quote-${i}`} className="my-2 border-l-2 border-cyan-500/60 pl-3 text-slate-300">{inlineMarkdown(quote[1])}</blockquote>);
      i++;
      continue;
    }
    const bullet = line.match(/^(\s*)[-*+]\s+(.+)$/);
    const numbered = line.match(/^\s*\d+[.)](?:\s+|(?=\*\*))(.+)$/);
    if (bullet || numbered) {
      const indent = bullet ? Math.min(6, Math.floor(bullet[1].length / 2)) : 0;
      const content = bullet ? bullet[2] : numbered![1];
      result.push(<div key={`list-${i}`} style={{ marginLeft: `${1 + indent}rem` }} className="flex gap-2 py-0.5 text-slate-200"><span className="text-cyan-400">{bullet ? '•' : `${line.match(/^\s*(\d+)/)?.[1]}.`}</span><span>{inlineMarkdown(content)}</span></div>);
      i++;
      continue;
    }
    result.push(<p key={`paragraph-${i}`} className="my-2 leading-relaxed text-slate-200">{inlineMarkdown(line)}</p>);
    i++;
  }
  return <div className="space-y-1">{result}</div>;
};
