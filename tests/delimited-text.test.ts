import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDelimitedText } from '../src/services/delimitedText';
test('CSV preserves quoted commas, newlines, Unicode and empty values', () => {
  assert.deepEqual(parseDelimitedText('\uFEFFname,note,score\r\n"Zoë, A","line 1\nline ""2""",\r\n'),
    [['name','note','score'],['Zoë, A','line 1\nline "2"','']]);
});
test('detects semicolon and tab delimiters outside quotes', () => {
  assert.deepEqual(parseDelimitedText('"a,b";c\n1;2'), [['a,b','c'],['1','2']]);
  assert.deepEqual(parseDelimitedText('a\tb\n1\t2'), [['a','b'],['1','2']]);
  assert.throws(() => parseDelimitedText('a,"unfinished'), /unfinished/);
});
test('CSV document preserves source rows and columns', async () => {
  const { parseAcademicDocument } = await import('../src/server/documentIntelligence');
  const doc = await parseAcademicDocument({ fileName: 'marks.csv', buffer: Buffer.from('name;note\nZoë;"first\nsecond"') });
  assert.match(doc.pages[0].citationLabel || '', /Rows 1/);
  assert.match(doc.extractedText, /Zoë/);
  assert.match(doc.extractedText, /first/);
  assert.match(doc.extractedText, /second/);
});
