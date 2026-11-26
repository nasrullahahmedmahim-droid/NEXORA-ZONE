import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MathText, normalizeOcrMath } from '../src/components/study/MathText';
import { StudyNoteRenderer } from '../src/components/study/StudyNoteRenderer';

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
