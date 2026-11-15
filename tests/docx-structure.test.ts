import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { extractDocxSections } from '../src/services/documentExtractors';

test('DOCX extraction preserves heading hierarchy, paragraph order, lists, tables and honest image warnings', async () => {
  const zip = new JSZip();
  zip.file('word/document.xml', `<w:document xmlns:w="w"><w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Routing Fundamentals</w:t></w:r></w:p>
    <w:p><w:r><w:t>A router forwards packets between networks.</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Reads the destination prefix</w:t></w:r></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Route</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Metric</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    <w:p><w:r><w:drawing/></w:r><w:r><w:t>See the topology image.</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Longest Prefix Match</w:t></w:r></w:p>
    <w:p><w:r><w:t>Select the most specific matching route.</w:t></w:r></w:p>
  </w:body></w:document>`);
  const sections = await extractDocxSections(await zip.generateAsync({ type: 'uint8array' }));
  assert.equal(sections.length, 2);
  assert.equal(sections[0].title, 'Routing Fundamentals');
  assert.equal(sections[0].headingLevel, 1);
  assert.match(sections[0].text, /Reads the destination prefix/);
  assert.match(sections[0].text, /Route \| Metric/);
  assert.deepEqual(sections[0].bullets, ['Reads the destination prefix']);
  assert.equal(sections[0].hasImages, true);
  assert.equal(sections[0].extractionStatus, 'partial');
  assert.equal(sections[1].title, 'Longest Prefix Match');
  assert.match(sections[1].text, /Select the most specific/);
});
