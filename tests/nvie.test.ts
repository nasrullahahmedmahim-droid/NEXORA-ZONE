import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { extractVisualEvidence, formatVisualEvidence, inferVisualTask, shutdownVisualWorker } from '../src/server/uvie/extraction';
import { isVisualEvidence, type VisualTask } from '../src/server/uvie/schema';

const python = process.env.NVIE_PYTHON || resolve('.venv-nvie', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const enabled = existsSync(python);
test.after(() => shutdownVisualWorker());
test('task hints and invalid inputs', async () => {
  assert.equal(inferVisualTask('Explain this graph'), 'chart');
  assert.equal(inferVisualTask('Explain this triangle'), 'geometry');
  assert.equal(inferVisualTask('Read these notes'), 'notes');
  assert.equal(isVisualEvidence({ version: 1 }), false);
  assert.equal(await extractVisualEvidence('data:image/png;base64,invalid', 'auto'), null);
});

test('local image extraction on educational and photographic fixtures', { skip: !enabled, timeout: 180000 }, async () => {
  const cases: [string, VisualTask][] = [
    ['tests/fixtures/study-vision/printed.png', 'notes'],
    ['tests/fixtures/study-vision/handwritten.jpg', 'notes'],
    ['tests/fixtures/nvie/equation.png', 'notes'],
    ['tests/fixtures/study-vision/geometry.png', 'geometry'],
    ['tests/fixtures/nvie/bars.png', 'chart'],
    ['tests/fixtures/study-vision/graph.png', 'chart'],
    ['tests/fixtures/study-vision/flowchart.png', 'flowchart'],
    ['public/assets/aistudio/mehedi_hasan_rifat.jpeg', 'photo'],
    ['tests/fixtures/nvie/blurry.png', 'notes']
  ];
  for (const [file, task] of cases) {
    const bytes = await readFile(file);
    const mime = /\.jpe?g$/i.test(file) ? 'jpeg' : 'png';
    const evidence = await extractVisualEvidence(`data:image/${mime};base64,${bytes.toString('base64')}`, task);
    assert.ok(evidence, file + ' should return validated evidence');
    assert.equal(isVisualEvidence(evidence), true);
    assert.equal(evidence.semanticAnswer, false);
    if (file.includes('printed')) assert.match(evidence.text.map(t => t.text).join(' '), /cell|mitosis/i);
    if (file.includes('equation')) assert.match(evidence.text.map(t => t.text).join(' '), /2x|11|solve/i);
    if (task === 'geometry') assert.ok(evidence.shapes.length, 'geometry shapes');
    if (task === 'chart') assert.ok(evidence.chart, 'chart candidates');
    if (file.includes('blurry')) assert.ok(evidence.warnings.some(w => /blur|resolution/i.test(w)));
    if (task === 'photo') assert.equal(evidence.objects.length, 0, 'no unconfigured object labels');
    if (evidence.text.length) assert.match(formatVisualEvidence(evidence) || '', /extraction/i);
  }
});
