export type StudyMathPart =
  | { kind: 'text'; value: string }
  | { kind: 'math'; value: string; display: boolean }
  | { kind: 'pending'; value: string; display: boolean };

/** Repair common transport artifacts without interpreting LaTeX commands as escapes. */
export function normalizeOcrMath(input: string): string {
  return input
    .replace(/&#x0*20;|&#0*32;|&nbsp;|&#x0*a0;|&#0*160;/gi, ' ')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '\\')
    .replace(/(?<!\\)\\\\(?=[A-Za-z,;!])/g, '\\');
}

/** Separate math before parsing Markdown so underscores and stars inside TeX survive. */
export function studyMathParts(input: string, streaming = false): StudyMathPart[] {
  const source = input;
  const parts: StudyMathPart[] = [];
  let start = 0;
  let index = 0;
  const text = (end: number) => {
    if (end > start) {
      const value = source.slice(start, end).split(/(\x60{3}[\s\S]*?\x60{3}|\x60[^\x60\n]*\x60)/g)
        .map((part, i) => i % 2 ? part : normalizeOcrMath(part)
          .replace(/\\r\\n|\\n(?=\s|\\|[#*]|$)/g, '\n')).join('');
      parts.push({ kind: 'text', value });
    }
  };
  while (index < source.length) {
    // Keep Markdown code spans and fences literal.
    if (source[index] === '`') {
      let size = 1;
      while (source[index + size] === '`') size++;
      const close = source.indexOf('`'.repeat(size), index + size);
      index = close < 0 ? source.length : close + size;
      continue;
    }
    const delimiters = [
      { open: '\\\\[', close: '\\\\]', display: true },
      { open: '\\[', close: '\\]', display: true },
      { open: '\\\\(', close: '\\\\)', display: false },
      { open: '\\(', close: '\\)', display: false },
      { open: '$$', close: '$$', display: true },
      { open: '$', close: '$', display: false }
    ];
    const delimiter = delimiters.find(item => source.startsWith(item.open, index));
    if (!delimiter || (source[index] === '$' && index > 0 && source[index - 1] === '\\')) {
      index++;
      continue;
    }
    const from = index + delimiter.open.length;
    const end = source.indexOf(delimiter.close, from);
    if (end < 0 && streaming && (delimiter.open !== '$' || /[\\^_={]/.test(source.slice(from)))) {
      text(index);
      parts.push({ kind: 'pending', value: '', display: delimiter.display });
      return parts;
    }
    if (end < 0 || (!delimiter.display && source.slice(from, end).includes('\n')) ||
        (delimiter.open === '$' && (/^\s|\s$/.test(source.slice(from, end)) || !source.slice(from, end)))) {
      index += delimiter.open.length;
      continue;
    }
    text(index);
    const value = normalizeOcrMath(source.slice(from, end)).trim();
    // A doubled delimiter indicates a serialized TeX span. Decode its
    // remaining escaped spacing commands while preserving doubled row breaks.
    const decoded = delimiter.open.startsWith('\\\\') ? value.replace(/\\\\/g, '\\') : value;
    parts.push({ kind: 'math', value: decoded, display: delimiter.display });
    index = end + delimiter.close.length;
    start = index;
  }
  text(source.length);
  return parts;
}
