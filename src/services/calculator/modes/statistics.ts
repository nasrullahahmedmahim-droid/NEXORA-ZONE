// Statistics engine & Probability Distributions (Mode 6: STAT & Mode 7: DIST)

export interface Stat1VarResult {
  n: number;
  sum: number;
  sumSq: number;
  mean: number;
  min: number;
  max: number;
  median: number;
  σx: number;
  sx: number;
  Q1: number;
  Q3: number;
}

export function stat1Var(data: number[]): Stat1VarResult | null {
  const n = data.length;
  if (n === 0) return null;
  const sum = data.reduce((s, v) => s + v, 0);
  const sumSq = data.reduce((s, v) => s + v * v, 0);
  const mean = sum / n;
  const variance = data.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
  const sVariance = n > 1 ? data.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1) : 0;
  const sorted = [...data].sort((a, b) => a - b);
  return {
    n,
    sum,
    sumSq,
    mean,
    min: sorted[0],
    max: sorted[n - 1],
    median: n % 2 === 0 ? (sorted[n / 2 - 1] + sorted[n / 2]) / 2 : sorted[Math.floor(n / 2)],
    σx: Math.sqrt(variance),
    sx: Math.sqrt(sVariance),
    Q1: sorted[Math.floor(n / 4)],
    Q3: sorted[Math.floor((3 * n) / 4)]
  };
}

export interface Stat2VarResult {
  n: number;
  meanX: number;
  meanY: number;
  a: number;
  b: number;
  r: number;
  r2: number;
}

export function stat2Var(xData: number[], yData: number[]): Stat2VarResult {
  const n = xData.length;
  const sx = stat1Var(xData);
  const sy = stat1Var(yData);
  if (!sx || !sy) throw new Error('Insufficient data');
  const sumXY = xData.reduce((s, v, i) => s + v * yData[i], 0);
  const Sxy = sumXY - n * sx.mean * sy.mean;
  const Sxx = xData.reduce((s, v) => s + (v - sx.mean) ** 2, 0);
  const Syy = yData.reduce((s, v) => s + (v - sy.mean) ** 2, 0);
  const b = Sxx !== 0 ? Sxy / Sxx : 0;
  const a = sy.mean - b * sx.mean;
  const r = Sxx !== 0 && Syy !== 0 ? Sxy / Math.sqrt(Sxx * Syy) : 0;
  return { n, meanX: sx.mean, meanY: sy.mean, a, b, r, r2: r * r };
}

// Probability distributions
export function normPDF(x: number, mu = 0, sigma = 1): number {
  return Math.exp(-0.5 * ((x - mu) / sigma) ** 2) / (sigma * Math.sqrt(2 * Math.PI));
}

export function normCDF(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const poly =
    t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const cdf = 1 - (1 / Math.sqrt(2 * Math.PI)) * Math.exp((-z * z) / 2) * poly;
  return z >= 0 ? cdf : 1 - cdf;
}

export function normInvCDF(p: number, mu = 0, sigma = 1): number {
  if (p <= 0 || p >= 1) throw new Error('Domain Error');
  const a = [2.50662823884, -18.61500062529, 41.39119773534, -25.44106049637];
  const b = [-8.4735109309, 23.08336743743, -21.06224101826, 3.13082909833];
  const c = [
    0.3374754822726147, 0.9761690190917186, 0.1607979714918209, 0.0276438810333863,
    0.0038405729373609, 0.0003951896511349, 0.0000321767881768, 0.0000002888167364,
    0.0000003960315187
  ];
  let z: number;
  if (p < 0.02425) {
    const q = Math.sqrt(-2 * Math.log(p));
    z =
      -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((c[6] * q + c[7]) * q + c[8]) * q + 1));
  } else if (p <= 1 - 0.02425) {
    const q = p - 0.5;
    const r = q * q;
    z =
      ((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * q) /
      ((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    z =
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((c[6] * q + c[7]) * q + c[8]) * q + 1));
  }
  return mu + sigma * z;
}

export function lgamma(x: number): number {
  const g = [
    0.9999999999999971, 57.15623566586292, -59.59796035547549, 14.13609797474175,
    -0.4919138160976202, 3.399464998481188e-5, 4.651620073793672e-5, -9.83426568497973e-5,
    1.580887032249125e-4, -2.102644417241061e-4, 2.174396181152126e-4, -1.643181065367639e-4,
    8.441822398385275e-5, -2.619083840158141e-5, 3.689918265953162e-6
  ];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
  x -= 1;
  let a = g[0];
  const t = x + 14.5;
  for (let i = 1; i < 15; i++) a += g[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

function betaCF(x: number, a: number, b: number): number {
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < 1e-30) d = 1e-30;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 100; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = 1 + aa / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = 1 + aa / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  return h;
}

export function betaI(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const lbeta = lgamma(a) + lgamma(b) - lgamma(a + b);
  if (x < (a + 1) / (a + b + 2)) {
    return (Math.exp(a * Math.log(x) + b * Math.log(1 - x) - lbeta) * betaCF(x, a, b)) / a;
  }
  return 1 - (Math.exp(b * Math.log(1 - x) + a * Math.log(x) - lbeta) * betaCF(1 - x, b, a)) / b;
}

export function tCDF(t: number, df: number): number {
  const x = df / (df + t * t);
  const p = betaI(x, df / 2, 0.5);
  return t >= 0 ? 1 - p / 2 : p / 2;
}

export function chi2CDF(x: number, df: number): number {
  if (x < 0) return 0;
  return betaI(x / 2, df / 2, 0.5);
}

export function binomialPMF(k: number, n: number, p: number): number {
  if (k < 0 || k > n) return 0;
  const logC = lgamma(n + 1) - lgamma(k + 1) - lgamma(n - k + 1);
  return Math.exp(logC + k * Math.log(p) + (n - k) * Math.log(1 - p));
}

export function binomialCDF(k: number, n: number, p: number): number {
  let s = 0;
  for (let i = 0; i <= k; i++) s += binomialPMF(i, n, p);
  return s;
}

export function poissonPMF(k: number, lambda: number): number {
  if (k < 0) return 0;
  return Math.exp(k * Math.log(lambda) - lambda - lgamma(k + 1));
}

export function poissonCDF(k: number, lambda: number): number {
  let s = 0;
  for (let i = 0; i <= k; i++) s += poissonPMF(i, lambda);
  return s;
}

export function geometricPMF(k: number, p: number): number {
  return Math.pow(1 - p, k - 1) * p;
}

export function geometricCDF(k: number, p: number): number {
  return 1 - Math.pow(1 - p, k);
}

export function hypergeoPMF(k: number, N: number, K: number, n: number): number {
  function combo(a: number, b: number): number {
    return Math.exp(lgamma(a + 1) - lgamma(b + 1) - lgamma(a - b + 1));
  }
  return (combo(K, k) * combo(N - K, n - k)) / combo(N, n);
}
