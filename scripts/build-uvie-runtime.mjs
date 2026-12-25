import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Render's native runtimes include python3 and pip. Keep local environments unchanged.
if (process.env.RENDER === 'true') {
  const target = fileURLToPath(new URL('../.uvie-python/', import.meta.url));
  const requirements = fileURLToPath(new URL('../nvie-requirements.txt', import.meta.url));
  mkdirSync(target, { recursive: true });
  const marker = fileURLToPath(new URL('../.uvie-python/.ready', import.meta.url));
  // Prefer Debian's Python 3.11/3.12, for which the pinned OCR wheels exist.
  const candidates = ['/usr/bin/python3', 'python3.11', 'python3.12', 'python3'];
  const interpreters = candidates.map(command => {
    const version = spawnSync(command, ['-c', 'import sys; print("%d.%d" % sys.version_info[:2])'], { encoding: 'utf8' });
    const pip = spawnSync(command, ['-m', 'pip', '--version'], { stdio: 'ignore' });
    return { command, version: version.stdout?.trim() || '', usable: version.status === 0 && pip.status === 0 };
  }).filter(item => item.usable);
  const interpreter = interpreters.find(item => /^3\.(10|11|12)$/.test(item.version)) || interpreters[0];
  if (!interpreter) {
    console.warn('UVIE OCR setup skipped because Python with pip is unavailable.');
    process.exit(0);
  }
  console.info('UVIE build Python version:', interpreter.version);
  // RapidOCR declares desktop OpenCV. Use its documented dependencies with
  // headless OpenCV on the server to avoid requiring a display library.
  const requirementsLines = readFileSync(requirements, 'utf8').split(/\r?\n/).filter(Boolean);
  const rapid = requirementsLines.find(line => line.startsWith('rapidocr-onnxruntime'));
  const runtime = requirementsLines.filter(line => !line.startsWith('rapidocr-onnxruntime'))
    .map(line => line.replace('opencv-python', 'opencv-python-headless'))
    .map(line => line === 'numpy<2.3' && Number(interpreter.version.split('.')[1]) >= 13 ? 'numpy>=2.3.2,<2.4' : line);
  const pip = (...args) => spawnSync(interpreter.command, ['-m', 'pip', 'install', '--disable-pip-version-check',
    '--only-binary=:all:', '--target', target, ...args], { stdio: 'inherit', timeout: 600000 }).status === 0;
  const installed = Boolean(rapid) && pip(...runtime, 'pyclipper', 'six', 'shapely!=2.0.4',
    'PyYAML', 'onnxruntime', 'tqdm') && pip('--no-deps', rapid);
  const check = installed && spawnSync(interpreter.command, ['-c',
    'import cv2, numpy, PIL, rapidocr_onnxruntime'], {
    env: { ...process.env, PYTHONPATH: target }, stdio: 'inherit', timeout: 60000
  }).status === 0;
  let extracted = false;
  if (check) {
    const image = readFileSync(new URL('../tests/fixtures/study-vision/printed.png', import.meta.url)).toString('base64');
    const worker = fileURLToPath(new URL('./uvie_worker.py', import.meta.url));
    const probe = spawnSync(interpreter.command, ['-u', worker], {
      input: JSON.stringify({ data: image, task: 'notes' }) + '\n', encoding: 'utf8',
      env: { ...process.env, PYTHONPATH: target }, timeout: 120000, maxBuffer: 10_000_000
    });
    try { extracted = probe.status === 0 && JSON.parse(probe.stdout.trim()).result?.text?.length > 0; } catch { /* failed probe */ }
  }
  if (check && extracted) {
    writeFileSync(marker, JSON.stringify({ python: interpreter.command }) + '\n');
    console.info('UVIE local OCR runtime passed the synthetic extraction probe.');
  } else {
    console.warn('UVIE local OCR runtime could not be installed; semantic vision remains available when configured.');
    if (existsSync(marker)) throw new Error('UVIE runtime marker exists but runtime validation failed.');
  }
}
