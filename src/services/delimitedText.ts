/** Parse delimited document data, including escaped quotes and multiline fields. */
export function parseDelimitedText(input: string, delimiter?: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  if (!delimiter) {
    const candidates = [',', ';', '\t'];
    const counts = new Map(candidates.map(c => [c, 0]));
    let quoted = false;
    for (let i = 0; i < text.length && i < 8192; i++) {
      const c = text[i];
      if (c === '"') {
        if (quoted && text[i + 1] === '"') i++;
        else quoted = !quoted;
      } else if (!quoted && (c === '\n' || c === '\r')) break;
      else if (!quoted && counts.has(c)) counts.set(c, counts.get(c)! + 1);
    }
    delimiter = candidates.reduce((a, b) => counts.get(b)! > counts.get(a)! ? b : a);
  }
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false, started = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && !started) {
      quoted = true; started = true;
    } else if (c === delimiter) {
      row.push(field); field = ''; started = false;
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = ''; started = false;
    } else { field += c; started = true; }
  }
  if (quoted) throw new Error('CSV contains an unfinished quoted field.');
  if (started || field || row.length) { row.push(field); rows.push(row); }
  return rows;
}
