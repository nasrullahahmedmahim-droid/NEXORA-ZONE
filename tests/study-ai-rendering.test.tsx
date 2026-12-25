import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MathText, normalizeOcrMath } from '../src/components/study/MathText';
import { StudyNoteRenderer } from '../src/components/study/StudyNoteRenderer';
import { studyMathParts } from '../src/components/study/studyMathFormatting';

test('math normalization collapses doubled transport escaping and preserves valid commands', () => {
  const escaped = "$\\\\int k f(x)\\\\,dx = k\\\\int f(x)\\\\,dx$";
  assert.equal(normalizeOcrMath(escaped), "$\\int k f(x)\\,dx = k\\int f(x)\\,dx$");
  assert.match(normalizeOcrMath("$\\in A$"), /\\in A/);
  assert.match(normalizeOcrMath("$a &= b \\\\ c &= d$"), /\\\\ c/);
});

test('math is typeset and absolute-value bars do not split a Markdown table cell', () => {
  const source = "| Rule | Result |\n| --- | --- |\n| Integral | $\\int_{\\left|x\\right|} k f(x)\\,dx = k\\int f(x)\\,dx$ |\n";
  const markup = renderToStaticMarkup(<StudyNoteRenderer content={source} />);
  assert.equal((markup.match(/<td\b/g) || []).length, 2);
  assert.match(markup, /katex/);
  assert.doesNotMatch(markup, /<code[^>]*>.*\\\\int/);
});

test('inline and display equations render through KaTeX', () => {
  const source = "Inline $\\frac{x^2}{2}$\n\n$$\n\\int_0^1 x\\,dx = \\frac12\n$$";
  const markup = renderToStaticMarkup(<MathText>{source}</MathText>);
  assert.ok((markup.match(/katex/g) || []).length > 1);
  assert.match(markup, /katex-display/);
});

test('pasted escaped display math and HTML spacing render as equations', () => {
  const source = String.raw`3.**Insert the known lengths**

&#x20;  \\[

\\  a = 3\\ \\text{cm},\\qquad b = 4\\ \\text{cm}.

\\]

4.**Solve for the hypotenuse**

\\[
c = \\sqrt{25\\ \\text{cm}^{2}} = 5\\ \\text{cm}.
\\]
`;
  const markup = renderToStaticMarkup(<StudyNoteRenderer content={source} />);
  assert.equal((markup.match(/class="katex-display"/g) || []).length, 2);
  assert.doesNotMatch(markup, /katex-error|&amp;#x20;|\\\[/);
  assert.match(markup, /Insert the known lengths/);
});

test('math is protected from Markdown emphasis and newline escape normalization', () => {
  const source = String.raw`The result is **$x_1 + \nu + \frac{1}{2}$** and \(\nabla f\).`;
  const parts = studyMathParts(source);
  assert.deepEqual(parts.filter(part => part.kind === 'math').map(part => part.value),
    [String.raw`x_1 + \nu + \frac{1}{2}`, String.raw`\nabla f`]);
  const markup = renderToStaticMarkup(<StudyNoteRenderer content={source} />);
  assert.match(markup, /katex/);
  assert.doesNotMatch(markup, /katex-error/);
});

test('streaming partial equations show a placeholder and code remains literal', () => {
  const partial = renderToStaticMarkup(<StudyNoteRenderer content={'Step\n\\[\\frac{1}{'} streaming />);
  assert.match(partial, /Equation…/);
  assert.doesNotMatch(partial, /frac/);
  const code = renderToStaticMarkup(<StudyNoteRenderer content={'\x60\x60\x60js\nconst s = "$x$";\n\x60\x60\x60'} />);
  assert.doesNotMatch(code, /class="katex/);
  assert.match(code, /const s/);
});

test('code examples retain literal backslashes and HTML entities', () => {
  const code = '\x60\x60\x60js\nconst value = "\\\\n &nbsp;";\n\x60\x60\x60';
  const markup = renderToStaticMarkup(<StudyNoteRenderer content={code} />);
  assert.match(markup, /\\\\n &amp;nbsp;/);
});
