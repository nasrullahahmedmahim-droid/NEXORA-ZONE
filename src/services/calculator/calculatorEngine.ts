// fx-991EX ClassWiz - Core Scientific Math Engine
import { create, all } from 'mathjs';

const math = create(all);
math.config({ number: 'number', precision: 14 });

export type AngleMode = 'DEG' | 'RAD' | 'GRAD';

let _angleMode: AngleMode = 'DEG';
export const setAngleMode = (m: AngleMode): void => { _angleMode = m; };
export const getAngleMode = (): AngleMode => _angleMode;

export function toRad(v: number): number {
  if (_angleMode === 'RAD') return v;
  if (_angleMode === 'GRAD') return (v * Math.PI) / 200;
  return (v * Math.PI) / 180;
}

export function fromRad(v: number): number {
  if (_angleMode === 'RAD') return v;
  if (_angleMode === 'GRAD') return (v * 200) / Math.PI;
  return (v * 180) / Math.PI;
}

// Answer memory
let _ans = 0;
let _preAns = 0;
export const setAns = (v: number): void => { _preAns = _ans; _ans = v; };
export const getAns = (): number => _ans;
export const getPreAns = (): number => _preAns;

// Variable memory (A-F, M, x, y)
export const VARS = ['A', 'B', 'C', 'D', 'E', 'F', 'M', 'x', 'y'] as const;
export type VarName = (typeof VARS)[number];
const _vars: Record<string, number> = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0, M: 0, x: 0, y: 0 };
export const setVar = (n: string, v: number): void => { _vars[n] = v; };
export const getVar = (n: string): number => _vars[n] || 0;
export const getAllVars = (): Record<string, number> => ({ ..._vars });

// M memory operations
export const mPlus = (v: number): void => { _vars.M = (_vars.M || 0) + v; };
export const mMinus = (v: number): void => { _vars.M = (_vars.M || 0) - v; };
export const mRecall = (): number => _vars.M || 0;
export const mClear = (): void => { _vars.M = 0; };

// Math scope with angle-mode aware trig, combinatorics, calculus helpers
export const SCOPE: Record<string, any> = {
  // Trigonometry
  sin: (v: number) => {
    const r = toRad(v);
    const s = Math.sin(r);
    return Math.abs(s) < 1e-14 ? 0 : s;
  },
  cos: (v: number) => {
    const r = toRad(v);
    const c = Math.cos(r);
    return Math.abs(c) < 1e-14 ? 0 : c;
  },
  tan: (v: number) => {
    const r = toRad(v);
    if (Math.abs(Math.cos(r)) < 1e-13) throw new Error('Math Error');
    const t = Math.tan(r);
    return Math.abs(t) < 1e-14 ? 0 : t;
  },
  asin: (v: number) => {
    if (v < -1 || v > 1) throw new Error('Domain Error');
    return fromRad(Math.asin(v));
  },
  acos: (v: number) => {
    if (v < -1 || v > 1) throw new Error('Domain Error');
    return fromRad(Math.acos(v));
  },
  atan: (v: number) => fromRad(Math.atan(v)),
  atan2: (y: number, x: number) => fromRad(Math.atan2(y, x)),

  // Hyperbolic
  sinh: (v: number) => Math.sinh(v),
  cosh: (v: number) => Math.cosh(v),
  tanh: (v: number) => Math.tanh(v),
  asinh: (v: number) => Math.asinh(v),
  acosh: (v: number) => {
    if (v < 1) throw new Error('Domain Error');
    return Math.acosh(v);
  },
  atanh: (v: number) => {
    if (Math.abs(v) >= 1) throw new Error('Domain Error');
    return Math.atanh(v);
  },

  // Logarithms
  log: (v: number) => {
    if (v <= 0) throw new Error('Domain Error');
    return Math.log(v);
  },
  log10: (v: number) => {
    if (v <= 0) throw new Error('Domain Error');
    return Math.log10(v);
  },
  log2: (v: number) => {
    if (v <= 0) throw new Error('Domain Error');
    return Math.log2(v);
  },
  logb: (v: number, b: number) => {
    if (v <= 0 || b <= 0 || b === 1) throw new Error('Domain Error');
    return Math.log(v) / Math.log(b);
  },

  // Roots & powers
  sqrt: (v: number) => {
    if (v < 0) throw new Error('Domain Error');
    return Math.sqrt(v);
  },
  cbrt: (v: number) => Math.cbrt(v),
  abs: (v: number) => Math.abs(v),
  exp: (v: number) => Math.exp(v),

  // Combinatorics
  factorial: (v: number) => {
    const roundV = Math.round(v);
    if (roundV < 0 || roundV > 69) throw new Error('Math Error');
    let r = 1;
    for (let i = 2; i <= roundV; i++) r *= i;
    return r;
  },
  nPr: (n: number, r: number) => {
    const roundN = Math.round(n);
    const roundR = Math.round(r);
    if (roundR > roundN || roundR < 0 || roundN < 0) throw new Error('Math Error');
    let res = 1;
    for (let i = roundN; i > roundN - roundR; i--) res *= i;
    return res;
  },
  nCr: (n: number, r: number) => {
    const roundN = Math.round(n);
    let roundR = Math.round(r);
    if (roundR > roundN || roundR < 0 || roundN < 0) throw new Error('Math Error');
    roundR = Math.min(roundR, roundN - roundR);
    let num = 1;
    let den = 1;
    for (let i = 0; i < roundR; i++) {
      num *= roundN - i;
      den *= i + 1;
    }
    return Math.round(num / den);
  },

  // Number theory
  gcd: (a: number, b: number) => {
    let x = Math.abs(Math.round(a));
    let y = Math.abs(Math.round(b));
    while (y) {
      const t = y;
      y = x % y;
      x = t;
    }
    return x;
  },
  lcm: (a: number, b: number) => {
    const g = SCOPE.gcd(a, b);
    return g === 0 ? 0 : Math.abs(Math.round(a) * Math.round(b)) / g;
  },
  mod: (a: number, b: number) => ((a % b) + b) % b,

  // Polar / Rectangular
  Pol: (x: number, y: number) => Math.sqrt(x * x + y * y),
  Rec: (r: number, t: number) => r * Math.cos(toRad(t)),

  // Misc
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  sign: Math.sign,
  max: (...a: number[]) => Math.max(...a),
  min: (...a: number[]) => Math.min(...a),

  // Constants
  pi: Math.PI,
  π: Math.PI,
  e: Math.E,
  Inf: Infinity
};

export function preprocess(expr: string): string {
  let e = expr.trim();

  // Canonicalize display symbols to ASCII operators
  e = e.replace(/×/g, '*');
  e = e.replace(/÷/g, '/');
  e = e.replace(/−/g, '-');
  e = e.replace(/π/g, 'pi');

  // Substitute memory values
  e = e.replace(/\bAns\b/g, String(_ans));
  e = e.replace(/\bPreAns\b/g, String(_preAns));

  // Exponent notation: 1.5×10^3 or 10^x
  e = e.replace(/(\d+(?:\.\d+)?)\s*\*\s*10\^([+-]?\d+)/g, '($1 * 10^$2)');

  // Degree symbol: strip
  e = e.replace(/°/g, '');

  // Combinatorics: 5P3 -> nPr(5,3), 5C3 -> nCr(5,3) (BEFORE implicit multiplication!)
  e = e.replace(/(\d+(?:\.\d+)?)P(\d+(?:\.\d+)?)/g, 'nPr($1,$2)');
  e = e.replace(/(\d+(?:\.\d+)?)C(\d+(?:\.\d+)?)/g, 'nCr($1,$2)');

  // Factorial: 5! -> factorial(5)
  e = e.replace(/(\d+)!/g, 'factorial($1)');

  // Implicit multiplication: 2pi -> 2*pi, 3sin(x) -> 3*sin(x), 2(3) -> 2*(3), )( -> )*(
  // Use word boundaries so identifiers like log10( are never split
  e = e.replace(/(\d)(pi|e\b)/g, '$1*$2');
  e = e.replace(/\b(\d+)\(/g, '$1*(');
  e = e.replace(/\b(\d+)([a-zA-Z])/g, '$1*$2');
  e = e.replace(/\)(\d)/g, ')*$1');
  e = e.replace(/\)\(/g, ')*(');

  // Logarithms
  e = e.replace(/\blog(?![0-9b_])\s*\(/g, 'log10(');
  e = e.replace(/\bln\s*\(/g, 'log(');
  e = e.replace(/log_(\w+)\s*\(/g, 'logb(');

  // Mod keyword
  e = e.replace(/\bmod\b/g, '%');

  return e;
}

export function evaluate(expr: string): number {
  try {
    const processed = preprocess(expr);
    const scopeWithVars = { ...SCOPE, ..._vars };
    const result = math.evaluate(processed, scopeWithVars);
    if (typeof result === 'number') {
      if (isNaN(result)) throw new Error('Math Error');
      return result;
    }
    if (result && typeof result.toNumber === 'function') return result.toNumber();
    if (result !== undefined) {
      const n = Number(result);
      if (!isNaN(n)) return n;
    }
    throw new Error('Syntax Error');
  } catch (err: any) {
    const msg = err?.message || 'Error';
    if (msg.includes('Math Error') || msg.includes('Domain Error')) throw err;
    if (msg.includes('Unexpected') || msg.includes('syntax') || msg.includes('parse')) throw new Error('Syntax Error');
    if (msg.includes('Undefined symbol')) {
      const sym = msg.match(/Undefined symbol (\w+)/)?.[1];
      throw new Error(sym ? `Unknown: ${sym}` : 'Syntax Error');
    }
    throw new Error(msg);
  }
}

export function formatResult(val: number): string {
  if (typeof val !== 'number') return String(val);
  if (!isFinite(val)) return val > 0 ? '∞' : '-∞';
  if (isNaN(val)) return 'Math Error';
  const abs = Math.abs(val);
  if (abs !== 0 && (abs >= 1e10 || abs < 1e-9)) {
    return val
      .toExponential(9)
      .replace(/\.?0+e/, 'e')
      .replace('e+', '×10^')
      .replace('e-', '×10^-')
      .replace('e', '×10^');
  }
  if (Number.isInteger(val) && abs < 1e12) return String(val);
  return parseFloat(val.toPrecision(10)).toString();
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x;
}

export interface FractionResult {
  n: number;
  d: number;
}

export function toFraction(val: number): FractionResult | null {
  if (!Number.isFinite(val)) return null;
  if (Number.isInteger(val)) return null;
  for (let d = 2; d <= 999; d++) {
    const n = Math.round(val * d);
    if (Math.abs(n / d - val) < 1e-10) {
      const g = gcd(Math.abs(n), d);
      const nd = n / g;
      const dd = d / g;
      if (dd === 1) return null;
      if (Math.abs(nd) > 9999 || dd > 9999) return null;
      return { n: nd, d: dd };
    }
  }
  return null;
}

// Numerical integration (15-point adaptive Gauss-Kronrod)
export function integrate(fn: (x: number) => number, a: number, b: number, tol = 1e-8): number {
  const nodes15 = [
    0, 0.2077849550078985, 0.4058451513773972, 0.5860872354676911,
    0.7415311855993945, 0.8648644233597691, 0.9491079123427585, 0.9914553711208126
  ];
  const wK15 = [
    0.2094821410847278, 0.2044329400752989, 0.1903505780647854, 0.1690047266392679,
    0.1406532597155259, 0.1047900103222502, 0.0630920926299786, 0.0229353220105292
  ];

  function gk15(x1: number, x2: number): number {
    const m = (x1 + x2) / 2;
    const h = (x2 - x1) / 2;
    let s = wK15[0] * fn(m);
    for (let i = 1; i < 8; i++) {
      s += wK15[i] * (fn(m + h * nodes15[i]) + fn(m - h * nodes15[i]));
    }
    return h * s;
  }

  function adapt(x1: number, x2: number, depth = 0): number {
    const whole = gk15(x1, x2);
    if (depth > 20) return whole;
    const m = (x1 + x2) / 2;
    const left = gk15(x1, m);
    const right = gk15(m, x2);
    if (Math.abs(left + right - whole) < tol) return left + right;
    return adapt(x1, m, depth + 1) + adapt(m, x2, depth + 1);
  }

  return adapt(a, b);
}

// Numerical derivative (5-point central difference)
export function derivative(fn: (x: number) => number, x: number): number {
  const h = Math.max(Math.abs(x) * 1e-5, 1e-7);
  return (-fn(x + 2 * h) + 8 * fn(x + h) - 8 * fn(x - h) + fn(x - 2 * h)) / (12 * h);
}

// Numerical summation
export function summation(fn: (i: number) => number, start: number, end: number): number {
  let sum = 0;
  for (let i = start; i <= end; i++) sum += fn(i);
  return sum;
}

// Polar / Rectangular
export function polToRec(r: number, theta: number): { x: number; y: number } {
  const rad = toRad(theta);
  return { x: r * Math.cos(rad), y: r * Math.sin(rad) };
}

export function recToPol(x: number, y: number): { r: number; theta: number } {
  return { r: Math.sqrt(x * x + y * y), theta: fromRad(Math.atan2(y, x)) };
}

// Random
export function ranNum(): number {
  return Math.floor(Math.random() * 1000) / 1000;
}

export function ranInt(a: number, b: number): number {
  return Math.floor(Math.random() * (b - a + 1)) + a;
}

// Prime factorization
export function factorize(n: number): number[] {
  let val = Math.abs(Math.round(n));
  if (val < 2) return [val];
  const factors: number[] = [];
  let d = 2;
  while (d * d <= val) {
    while (val % d === 0) {
      factors.push(d);
      val /= d;
    }
    d++;
  }
  if (val > 1) factors.push(val);
  return factors;
}
