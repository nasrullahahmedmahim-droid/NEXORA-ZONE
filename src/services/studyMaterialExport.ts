/** Convert generated study material to a readable, portable document body. */
function cleanInlineMarkdown(value: string): string {
  return value
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2')
    .replace(/(^|[^_])_([^_\n]+)_(?!_)/g, '$1$2')
    .replace(/~~(.*?)~~/g, '$1');
}

/** Preserve Markdown meaning while removing its presentation syntax for exports. */
export function markdownToReadableText(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const output: string[] = [];
  let inCode = false;
  let tableRows: string[][] = [];

  const flushTable = () => {
    if (!tableRows.length) return;
    const rows = tableRows.filter((row) => !row.every((cell) => /^:?-{2,}:?$/.test(cell.trim())));
    if (rows.length) {
      const width = Math.max(...rows.map((row) => row.length));
      const headers = rows[0].map((cell) => cleanInlineMarkdown(cell.trim()));
      for (const row of rows.slice(1)) {
        output.push('');
        for (let i = 0; i < width; i += 1) {
          const label = headers[i] || `Column ${i + 1}`;
          const value = cleanInlineMarkdown((row[i] || '').trim());
          if (label || value) output.push(`${label ? `${label}: ` : ''}${value}`);
        }
      }
      output.push('');
    }
    tableRows = [];
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      flushTable();
      inCode = !inCode;
      if (inCode) output.push('');
      continue;
    }
    if (inCode) { output.push(line); continue; }
    if (/^\s*\|/.test(line)) {
      tableRows.push(line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, '|')));
      continue;
    }
    flushTable();
    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      const text = cleanInlineMarkdown(heading[2]);
      output.push('', text, '='.repeat(Math.min(text.length, 72)), '');
      continue;
    }
    if (/^\s*(---+|___+|\*\*\*+)\s*$/.test(line)) { output.push(''); continue; }
    const item = line.match(/^\s*(?:[-+*]|(\d+)[.)])\s+(.+)$/);
    if (item) {
      output.push(item[1] ? `${item[1]}. ${cleanInlineMarkdown(item[2])}` : `• ${cleanInlineMarkdown(item[2])}`);
      continue;
    }
    if (/^\s*>/.test(line)) {
      output.push(cleanInlineMarkdown(line.replace(/^\s*>\s?/, '')));
      continue;
    }
    output.push(cleanInlineMarkdown(line));
  }
  flushTable();
  return output.join('\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function studyMaterialFilename(title: string, suffix: string): string {
  const base = title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '').slice(0, 100) || 'Study_Material';
  const cleanSuffix = suffix.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '') || 'Export';
  return `${base}_${cleanSuffix}_${new Date().toISOString().slice(0, 10)}.txt`;
}

export function studyMaterialMarkdownFilename(title: string, suffix: string): string {
  return studyMaterialFilename(title, suffix).replace(/\.txt$/i, '.md');
}

/** Keep headings, lists, equations, and tables intact in a Drive-readable export. */
export function formatStudyNoteExport(input: { title: string; subject?: string; topic?: string; content: string }): string {
  const metadata = [
    input.subject ? `**Course or subject:** ${input.subject}` : '',
    input.topic ? `**Topic:** ${input.topic}` : ''
  ].filter(Boolean);
  return [`# ${input.title}`, ...metadata, '', input.content.trim(), ''].join('\n');
}

export function formatFlashcardExport(input: { title: string; subject?: string; cards: Array<Record<string, any>> }): string {
  const sections = [`# ${input.title}`, input.subject ? `**Course or subject:** ${input.subject}` : '', `**Generated:** ${new Date().toISOString().slice(0, 10)}`].filter(Boolean);
  input.cards.forEach((card, index) => {
    sections.push('', `## Card ${index + 1}`, `**Question**  \n${String(card.front || card.question || '').trim()}`, `**Answer**  \n${String(card.back || card.answer || '').trim()}`);
    if (card.explanation) sections.push(`**Explanation:** ${String(card.explanation).trim()}`);
    if (card.topic) sections.push(`**Topic:** ${String(card.topic).trim()}`);
    if (card.difficulty) sections.push(`**Difficulty:** ${String(card.difficulty).trim()}`);
    const refs = card.sourceReferences || card.sourceReference;
    if (refs?.length) sections.push(`**Source:** ${Array.isArray(refs) ? refs.join('; ') : String(refs)}`);
  });
  return sections.join('\n') + '\n';
}

export function formatExamExport(input: { title: string; subject?: string; difficulty?: string; questions: Array<Record<string, any>> }): string {
  const sections = [input.title, input.subject ? `Course or subject: ${input.subject}` : '', input.difficulty ? `Difficulty: ${input.difficulty}` : '', 'Instructions: Answer each question before reviewing the answer key.', '', 'QUESTIONS'];
  input.questions.forEach((question, index) => {
    sections.push('', `${index + 1}. ${String(question.question || '').trim()}`);
    (question.options || []).forEach((option: string, optionIndex: number) => sections.push(`   ${String.fromCharCode(65 + optionIndex)}. ${option}`));
    if (question.marks != null) sections.push(`Marks: ${question.marks}`);
    if (question.sourceReferences?.length) sections.push(`Source: ${question.sourceReferences.join('; ')}`);
  });
  sections.push('', 'ANSWER KEY');
  input.questions.forEach((question, index) => {
    const answerIndex = Number(question.correctOptionIndex);
    const answer = Number.isInteger(answerIndex) ? question.options?.[answerIndex] : question.correctAnswer;
    sections.push('', `${index + 1}. ${String(answer ?? '').trim()}`);
    if (question.explanation) sections.push(`Explanation: ${String(question.explanation).trim()}`);
  });
  return sections.join('\n').trim() + '\n';
}
