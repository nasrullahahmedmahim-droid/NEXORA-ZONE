import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
const python = process.env.NVIE_PYTHON || resolve('.venv-nvie', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
test('scanned PDF retains local OCR when vision providers are unavailable', { skip: !existsSync(python), timeout: 120000 }, async () => {
  const pdf = execFileSync(python, ['-c', `
from PIL import Image, ImageDraw, ImageFont
import io, sys
im = Image.new('RGB', (1200, 800), 'white')
font = ImageFont.load_default(size=38)
d = ImageDraw.Draw(im)
d.text((70, 100), 'Cell division creates two daughter cells.', fill='black', font=font)
d.text((70, 190), 'Mitosis is a stage of cell division.', fill='black', font=font)
out = io.BytesIO()
im.save(out, format='PDF', resolution=120)
sys.stdout.buffer.write(out.getvalue())
`]);
  const saved = { ...process.env };
  try {
    for (const key of ['OPENROUTER_API_KEY','OPENAI_API_KEY','GROQ_API_KEY','GEMINI_API_KEY','GOOGLE_API_KEY']) process.env[key] = '';
    process.env.GEMINI_ENABLED = 'false';
    const { parseAcademicDocument } = await import('../src/server/documentIntelligence');
    const { shutdownVisualWorker } = await import('../src/server/uvie/extraction');
    try {
      const doc = await parseAcademicDocument({ fileName: 'scan.pdf', buffer: pdf });
      assert.match(doc.extractedText, /mitosis|cell division/i);
      assert.ok(doc.pages[0].pageNumber === 1);
    } finally { shutdownVisualWorker(); }
  } finally { Object.assign(process.env, saved); }
});
