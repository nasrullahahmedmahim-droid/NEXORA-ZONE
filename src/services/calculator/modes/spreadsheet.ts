// Spreadsheet engine: 5 columns (A-E) x 45 rows (Mode 8: SHEET)
export const COLS = 5;
export const ROWS = 45;

export function emptyGrid(): string[][] {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(''));
}

export function cellRef(ref: string, grid: string[][]): number {
  const m = ref.match(/^([A-E])(\d+)$/i);
  if (!m) return NaN;
  const col = m[1].toUpperCase().charCodeAt(0) - 65;
  const row = parseInt(m[2], 10) - 1;
  if (row < 0 || row >= ROWS || col < 0 || col >= COLS) return NaN;
  return parseFloat(grid[row][col]) || 0;
}

export function rangeVals(ref: string, grid: string[][]): number[] | null {
  const m = ref.match(/^([A-E])(\d+):([A-E])(\d+)$/i);
  if (!m) return null;
  const c1 = m[1].toUpperCase().charCodeAt(0) - 65;
  const r1 = parseInt(m[2], 10) - 1;
  const c2 = m[3].toUpperCase().charCodeAt(0) - 65;
  const r2 = parseInt(m[4], 10) - 1;
  const vals: number[] = [];
  for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) {
    for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) {
      vals.push(parseFloat(grid[r][c]) || 0);
    }
  }
  return vals;
}

export function evaluateCell(expr: string, grid: string[][], row: number, col: number): string | number {
  if (!expr || expr.trim() === '') return '';
  if (expr.startsWith('=')) {
    return evalFormula(expr.slice(1), grid, row, col);
  }
  const n = parseFloat(expr);
  return isNaN(n) ? expr : n;
}

function evalFormula(expr: string, grid: string[][], curRow: number, curCol: number): string | number {
  try {
    const fnMatch = expr.match(/^(SUM|MEAN|MAX|MIN|COUNT|PRODUCT)\(([^)]+)\)$/i);
    if (fnMatch) {
      const fn = fnMatch[1].toUpperCase();
      const arg = fnMatch[2];
      const vals = rangeVals(arg, grid) || [cellRef(arg, grid)];
      if (fn === 'SUM') return vals.reduce((s, v) => s + v, 0);
      if (fn === 'MEAN') return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 0;
      if (fn === 'MAX') return Math.max(...vals);
      if (fn === 'MIN') return Math.min(...vals);
      if (fn === 'COUNT') return vals.length;
      if (fn === 'PRODUCT') return vals.reduce((s, v) => s * v, 1);
    }
    const sanitized = expr.replace(/([A-E]\d+)/gi, (ref) => String(cellRef(ref, grid)));
    if (!/^[0-9+\-*/().\s]+$/.test(sanitized)) return 'ERR';
    // eslint-disable-next-line no-new-func
    const val = Function(`"use strict"; return (${sanitized});`)();
    return typeof val === 'number' && !isNaN(val) ? val : 'ERR';
  } catch {
    return 'ERR';
  }
}
