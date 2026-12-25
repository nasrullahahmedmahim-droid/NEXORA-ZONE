import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import 'katex/dist/katex.min.css';
import { StudyNoteRenderer } from '../../src/components/study/StudyNoteRenderer';

const example = [
  '3.**Insert the known lengths**',
  '&#x20;  \\\\[',
  '\\\\  a = 3\\\\ \\\\text{cm},\\\\qquad b = 4\\\\ \\\\text{cm}.',
  '\\\\]',
  '4.**Solve for the hypotenuse**',
  '\\\\[',
  'c = \\\\sqrt{25\\\\ \\\\text{cm}^{2}} = 5\\\\ \\\\text{cm}.',
  '\\\\]',
  '5.**Interpret the result**',
  '\\\\[',
  '\\\\boxed{x = 5\\\\ \\\\text{cm}}',
  '\\\\]'
].join('\n\n');

createRoot(document.getElementById('root')!).render(
  <main style={{ maxWidth: 680, margin: '2rem auto', padding: '1.5rem', background: '#0f172a', color: '#e2e8f0' }}>
    <StudyNoteRenderer content={example} />
  </main>
);
