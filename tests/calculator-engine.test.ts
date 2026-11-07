import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluate,
  setAngleMode,
  toFraction,
  integrate,
  derivative,
  summation,
  setVar,
  getVar,
  setAns,
  getAns
} from '../src/services/calculator/calculatorEngine.ts';
import { parseComplex, cAdd, cAbs, formatComplex } from '../src/services/calculator/modes/complex.ts';
import { matDet, matMul } from '../src/services/calculator/modes/matrix.ts';
import { vDot, vCross, vMag } from '../src/services/calculator/modes/vector.ts';
import { solveQuadratic, solveLinear } from '../src/services/calculator/modes/equation.ts';
import { convertAll } from '../src/services/calculator/modes/baseN.ts';
import { stat1Var, normCDF } from '../src/services/calculator/modes/statistics.ts';
import { evaluateCell } from '../src/services/calculator/modes/spreadsheet.ts';
import { CONSTANTS } from '../src/services/calculator/constants.ts';
import { CONV_CATEGORIES, convert } from '../src/services/calculator/conversions.ts';

test('Core Math Engine: arithmetic and operator precedence', () => {
  assert.equal(evaluate('2 + 3 * 4'), 14);
  assert.equal(evaluate('(2 + 3) * 4'), 20);
  assert.equal(evaluate('2^3 + 1'), 9);
  assert.equal(evaluate('10 / 2 - 3'), 2);
});

test('Core Math Engine: angle modes (DEG and RAD)', () => {
  setAngleMode('DEG');
  assert.ok(Math.abs(evaluate('sin(90)') - 1) < 1e-12);
  assert.ok(Math.abs(evaluate('cos(0)') - 1) < 1e-12);
  assert.ok(Math.abs(evaluate('tan(45)') - 1) < 1e-12);

  setAngleMode('RAD');
  assert.ok(Math.abs(evaluate('sin(pi / 2)') - 1) < 1e-12);
  assert.ok(Math.abs(evaluate('cos(pi)') - (-1)) < 1e-12);
  setAngleMode('DEG');
});

test('Core Math Engine: combinatorics, roots, logs, and factorials', () => {
  assert.equal(evaluate('5!'), 120);
  assert.equal(evaluate('5P2'), 20);
  assert.equal(evaluate('5C2'), 10);
  assert.equal(evaluate('sqrt(144)'), 12);
  assert.equal(evaluate('cbrt(27)'), 3);
  assert.equal(evaluate('log10(1000)'), 3);
  assert.ok(Math.abs(evaluate('ln(e)') - 1) < 1e-12);
  assert.equal(evaluate('gcd(24, 36)'), 12);
  assert.equal(evaluate('lcm(4, 6)'), 12);
});

test('Core Math Engine: variables and Ans memory', () => {
  setAns(42);
  assert.equal(getAns(), 42);
  assert.equal(evaluate('Ans + 8'), 50);

  setVar('A', 7);
  assert.equal(getVar('A'), 7);
  assert.equal(evaluate('A * 6'), 42);
});

test('Core Math Engine: Natural display fraction detection (S<=>D)', () => {
  const frac1 = toFraction(0.75);
  assert.deepEqual(frac1, { n: 3, d: 4 });
  const frac2 = toFraction(0.125);
  assert.deepEqual(frac2, { n: 1, d: 8 });
  const frac3 = toFraction(0.333333333333);
  assert.deepEqual(frac3, { n: 1, d: 3 });
  assert.equal(toFraction(5), null);
});

test('Core Math Engine: numerical calculus (integration & differentiation)', () => {
  // Integral of x^2 from 0 to 1 is 1/3 ≈ 0.33333333
  const integ = integrate((x) => x * x, 0, 1);
  assert.ok(Math.abs(integ - 1 / 3) < 1e-6);

  // Derivative of x^2 at x = 3 is 2*3 = 6
  const deriv = derivative((x) => x * x, 3);
  assert.ok(Math.abs(deriv - 6) < 1e-5);

  // Summation of i from 1 to 5 is 15
  assert.equal(summation((i) => i, 1, 5), 15);
});

test('Complex Numbers Mode: arithmetic, magnitude, and polar formatting', () => {
  const c1 = parseComplex('3+4i')!;
  const c2 = parseComplex('1-2i')!;
  assert.ok(c1 && c2);
  const sum = cAdd(c1, c2);
  assert.deepEqual(sum, { re: 4, im: 2 });
  assert.equal(cAbs(c1), 5);
  assert.equal(formatComplex(c1), '3+4i');
  assert.equal(formatComplex({ re: 0, im: 1 }), 'i');
});

test('Matrix Mode: 2x2 and 3x3 determinant and multiplication', () => {
  const a = [
    [1, 2],
    [3, 4]
  ];
  assert.equal(matDet(a), -2);

  const b = [
    [2, 0],
    [1, 2]
  ];
  const prod = matMul(a, b);
  assert.deepEqual(prod, [
    [4, 4],
    [10, 8]
  ]);

  const m3 = [
    [6, 1, 1],
    [4, -2, 5],
    [2, 8, 7]
  ];
  assert.equal(matDet(m3), -306);
});

test('Vector Mode: 3D dot product, cross product, and magnitude', () => {
  const v1 = [1, 2, 3];
  const v2 = [4, 5, 6];
  assert.equal(vDot(v1, v2), 32);
  assert.deepEqual(vCross([1, 0, 0], [0, 1, 0]), [0, 0, 1]);
  assert.equal(vMag([3, 4, 0]), 5);
});

test('Equation Mode: quadratic real/complex roots and linear systems', () => {
  // x^2 - 5x + 6 = 0 => roots 3 and 2
  const quadRoots = solveQuadratic(1, -5, 6);
  assert.equal(quadRoots.length, 2);
  assert.ok(quadRoots.some((r) => Math.abs(r.re - 3) < 1e-6));
  assert.ok(quadRoots.some((r) => Math.abs(r.re - 2) < 1e-6));

  // x^2 + 1 = 0 => roots ±i
  const complexRoots = solveQuadratic(1, 0, 1);
  assert.equal(complexRoots.length, 2);
  assert.ok(complexRoots.some((r) => Math.abs(r.im - 1) < 1e-6));
  assert.ok(complexRoots.some((r) => Math.abs(r.im - (-1)) < 1e-6));

  // Linear system: x + y = 5, x - y = 1 => x = 3, y = 2
  const linearSol = solveLinear(
    [
      [1, 1],
      [1, -1]
    ],
    [5, 1]
  );
  assert.deepEqual(linearSol, [3, 2]);
});

test('Base-N Mode: conversion between DEC, BIN, OCT, HEX', () => {
  const conv = convertAll(255);
  assert.equal(conv.dec, '255');
  assert.equal(conv.bin, '11111111');
  assert.equal(conv.oct, '377');
  assert.equal(conv.hex, 'FF');
});

test('Statistics & Distribution Mode: 1-var stats and normal CDF', () => {
  const stats = stat1Var([1, 2, 3, 4, 5])!;
  assert.ok(stats);
  assert.equal(stats.mean, 3);
  assert.equal(stats.min, 1);
  assert.equal(stats.max, 5);
  assert.equal(stats.median, 3);

  // Normal distribution CDF at z=0 is 0.5
  assert.ok(Math.abs(normCDF(0) - 0.5) < 1e-6);
});

test('Spreadsheet Mode: evaluation and range formula', () => {
  const grid = [
    ['10', '20', '', '', ''],
    ['30', '40', '', '', ''],
    ...Array.from({ length: 43 }, () => ['', '', '', '', ''])
  ];
  assert.equal(evaluateCell('=A1+B1', grid, 0, 2), 30);
  assert.equal(evaluateCell('=SUM(A1:B2)', grid, 0, 2), 100);
});

test('Physical Constants: verified values and categories', () => {
  assert.equal(CONSTANTS.length, 47);
  const c = CONSTANTS.find((item) => item.symbol === 'c');
  assert.ok(c);
  assert.equal(c.value, 299792458);
});

test('Engineering Converter: length, mass, and temperature', () => {
  const lenCat = CONV_CATEGORIES.find((cat) => cat.name === 'Length')!;
  assert.ok(lenCat);
  const mToKm = convert(1000, 'm', 'km', lenCat);
  assert.equal(mToKm, 1);

  const tempCat = CONV_CATEGORIES.find((cat) => cat.name === 'Temperature')!;
  assert.ok(tempCat);
  const cToF = convert(100, '°C', '°F', tempCat);
  assert.ok(Math.abs(cToF - 212) < 1e-6);
});
