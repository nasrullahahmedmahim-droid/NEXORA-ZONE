// Convert the common Office Math (OMML) structures used in Word and PowerPoint.
// Unknown structures retain their text rather than inventing mathematical meaning.
type MathNode = { name: string; attributes: string; text: string; children: MathNode[] };

function decode(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, code: string) => {
    if (code[0] === '#') {
      const n = code[1]?.toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : entity;
    }
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[code.toLowerCase()] || entity;
  });
}

function latexText(value: string): string {
  const symbols: Record<string, string> = {
    'α': '\\alpha ', 'β': '\\beta ', 'γ': '\\gamma ', 'δ': '\\delta ', 'θ': '\\theta ',
    'λ': '\\lambda ', 'μ': '\\mu ', 'π': '\\pi ', 'σ': '\\sigma ', 'ω': '\\omega ',
    '∞': '\\infty ', '≤': '\\le ', '≥': '\\ge ', '≠': '\\ne ', '×': '\\times ',
    '·': '\\cdot ', '∂': '\\partial ', '∇': '\\nabla ', '∈': '\\in ', '±': '\\pm ',
    '−': '-', '∑': '\\sum ', '∫': '\\int ', '∏': '\\prod '
  };
  return Array.from(value, char => symbols[char] ?? (/[#$%&_{}]/.test(char) ? '\\' + char : char)).join('');
}

function parseMath(xml: string): MathNode | undefined {
  const root: MathNode = { name: '', attributes: '', text: '', children: [] };
  const stack = [root];
  for (const token of xml.match(/<[^>]*>|[^<]+/g) || []) {
    if (token.startsWith('</')) {
      if (stack.length > 1) stack.pop();
    } else if (token.startsWith('<')) {
      const match = /^<([\w:.-]+)([\s\S]*?)\/?\s*>$/.exec(token);
      if (!match) continue;
      const node: MathNode = { name: match[1].split(':').pop() || '', attributes: match[2], text: '', children: [] };
      stack[stack.length - 1].children.push(node);
      if (!/\/\s*>$/.test(token)) stack.push(node);
    } else stack[stack.length - 1].text += decode(token);
  }
  return root.children[0];
}

function render(node: MathNode): string {
  const child = (name: string) => node.children.find(item => item.name === name);
  const part = (name: string) => child(name) ? render(child(name)!) : '';
  const prop = (group: string, name: string, fallback: string) => {
    const value = child(group)?.children.find(item => item.name === name)?.attributes.match(/(?:^|\s)(?:\w+:)?val="([^"]*)"/)?.[1];
    return value === undefined ? fallback : decode(value);
  };
  switch (node.name) {
    case 't': return latexText(node.text);
    case 'f': return `\\frac{${part('num')}}{${part('den')}}`;
    case 'sSup': return `{${part('e')}}^{${part('sup')}}`;
    case 'sSub': return `{${part('e')}}_{${part('sub')}}`;
    case 'sSubSup': return `{${part('e')}}_{${part('sub')}}^{${part('sup')}}`;
    case 'rad': return `\\sqrt${part('deg') ? '[' + part('deg') + ']' : ''}{${part('e')}}`;
    case 'd': return `\\left${prop('dPr', 'begChr', '(') || '.'}${node.children.filter(n => n.name === 'e').map(render).join(', ')}\\right${prop('dPr', 'endChr', ')') || '.'}`;
    case 'nary': {
      const operator = latexText(prop('naryPr', 'chr', '∫')).trim();
      return operator + (part('sub') ? `_{${part('sub')}}` : '') + (part('sup') ? `^{${part('sup')}}` : '') + ' ' + part('e');
    }
    case 'm': return '\\begin{matrix}' + node.children.filter(n => n.name === 'mr').map(render).join(' \\\\ ') + '\\end{matrix}';
    case 'mr': return node.children.filter(n => n.name === 'e').map(render).join(' & ');
    default:
      if (node.name.endsWith('Pr') || node.name === 'ctrlPr') return '';
      return node.children.map(render).join('');
  }
}

/** Replace inline Office Math with XML-safe text in the surrounding paragraph. */
export function replaceOfficeMath(xml: string, textTag: 'w:t' | 'a:t'): string {
  return xml.replace(/<m:oMath(?:\s[^>]*)?>[\s\S]*?<\/m:oMath>/gi, original => {
    const node = parseMath(original);
    const latex = node && render(node).trim();
    if (!latex) return original;
    const escaped = latex.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<${textTag}>$${escaped}$</${textTag}>`;
  });
}
