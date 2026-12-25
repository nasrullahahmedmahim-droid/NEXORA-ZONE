import React from 'react';
import katex from 'katex';
import { studyMathParts } from './studyMathFormatting';
export { normalizeOcrMath } from './studyMathFormatting';

export function MathFormula({ value, display = false }: { value: string; display?: boolean }) {
  const html = katex.renderToString(value, {
    displayMode: display, throwOnError: false, strict: 'ignore', trust: false, output: 'htmlAndMathml'
  });
  if (display) return <span className="my-3 block max-w-full overflow-x-auto py-1 text-center whitespace-normal" dangerouslySetInnerHTML={{ __html: html }} />;
  return <span className="inline-block max-w-full align-middle whitespace-normal" dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Render equations as math while keeping surrounding text readable. */
export const MathText: React.FC<{ children: string; className?: string }> = ({ children, className }) => (
  <div className={className}>
    {studyMathParts(children || '').map((part, index) => part.kind === 'math'
      ? <MathFormula key={index} value={part.value} display={part.display} />
      : <React.Fragment key={index}>{part.value}</React.Fragment>)}
  </div>
);
