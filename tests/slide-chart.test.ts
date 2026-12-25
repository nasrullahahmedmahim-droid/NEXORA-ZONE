import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { extractPptxSlides } from '../src/services/documentExtractors';

test('scatter chart points retain paired coordinates and missing values', async () => {
  const zip = new JSZip();
  zip.file('ppt/slides/slide1.xml', '<p:sld><a:p><a:r><a:t>Experiment</a:t></a:r></a:p></p:sld>');
  zip.file('ppt/slides/_rels/slide1.xml.rels', '<Relationships><Relationship Id="rId1" Type="http://example/chart" Target="../charts/chart1.xml"/></Relationships>');
  zip.file('ppt/charts/chart1.xml', '<c:chart><c:scatterChart><c:ser><c:tx><c:v>Series A</c:v></c:tx><c:xVal><c:numCache><c:pt idx="0"><c:v>1</c:v></c:pt><c:pt idx="2"><c:v>3</c:v></c:pt></c:numCache></c:xVal><c:yVal><c:numCache><c:pt idx="0"><c:v>5</c:v></c:pt><c:pt idx="1"><c:v>8</c:v></c:pt></c:numCache></c:yVal></c:ser></c:scatterChart></c:chart>');
  const slides = await extractPptxSlides(await zip.generateAsync({ type: 'uint8array' }));
  assert.match(slides[0].text, /scatterChart/);
  assert.match(slides[0].text, /point 1 \(x=1, y=5\)/);
  assert.match(slides[0].text, /point 2 \(x=\?, y=8\)/);
  assert.match(slides[0].text, /point 3 \(x=3, y=\?\)/);
  assert.equal(slides[0].citationLabel, 'Slide 1');
});
