import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { extractDocxSections, extractPptxSlides } from '../src/services/documentExtractors';
import { replaceOfficeMath } from '../src/services/officeMath';
import { splitDocumentIntoChunks } from '../src/server/ragRetrieval';

const equation = '<m:oMath><m:f><m:num><m:r><m:t>x</m:t></m:r></m:num><m:den><m:sSup><m:e><m:r><m:t>y</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:den></m:f></m:oMath>';

test('Office equations retain fractions and exponents in document and slide citations', async () => {
  const word = new JSZip();
  word.file('word/document.xml', '<w:document><w:body><w:p><w:r><w:t>Compute </w:t></w:r>' + equation + '</w:p></w:body></w:document>');
  const sections = await extractDocxSections(await word.generateAsync({ type: 'uint8array' }));
  assert.match(sections[0].text, /\$\\frac\{x\}\{\{y\}\^\{2\}\}\$/);
  const slides = new JSZip();
  slides.file('ppt/slides/slide1.xml', '<p:sld><a:p><a:r><a:t>Formula </a:t></a:r>' + equation + '</a:p></p:sld>');
  const extracted = await extractPptxSlides(await slides.generateAsync({ type: 'uint8array' }));
  assert.match(extracted[0].text, /\\frac/);
  const chunks = splitDocumentIntoChunks(extracted, { sourceType: 'pptx' });
  assert.equal(chunks[0].metadata.citationLabel, 'Slide 1');
  assert.match(chunks[0].content, /\\frac/);
  assert.match(replaceOfficeMath('<m:oMath><m:rad><m:e><m:r><m:t>α</m:t></m:r></m:e></m:rad></m:oMath>', 'w:t'), /\\sqrt\{\\alpha/);
});

test('Word footnotes follow their reference into extracted sections', async () => {
  const word = new JSZip();
  word.file('word/document.xml', '<w:document><w:body><w:p><w:r><w:t>Energy</w:t><w:footnoteReference w:id="2"/></w:r></w:p></w:body></w:document>');
  word.file('word/footnotes.xml', '<w:footnotes><w:footnote w:id="2"><w:p><w:r><w:t>Measured in joules.</w:t></w:r></w:p></w:footnote></w:footnotes>');
  const sections = await extractDocxSections(await word.generateAsync({ type: 'uint8array' }));
  assert.match(sections[0].text, /Energy.*footnote 2: Measured in joules/);
});
