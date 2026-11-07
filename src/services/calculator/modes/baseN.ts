// Base-N conversions & 32-bit integer logic operations (Mode 3: BASEN)

export function toBin(n: number): string {
  return (n >>> 0).toString(2);
}

export function toOct(n: number): string {
  return (n >>> 0).toString(8);
}

export function toDec(n: number): string {
  return (n >>> 0).toString(10);
}

export function toHex(n: number): string {
  return (n >>> 0).toString(16).toUpperCase();
}

export function fromBase(str: string, base: number): number {
  const v = parseInt(str.replace(/\s/g, ''), base);
  if (isNaN(v)) throw new Error('Input Error');
  return v;
}

export function logicAnd(a: number, b: number): number {
  return (a & b) >>> 0;
}

export function logicOr(a: number, b: number): number {
  return (a | b) >>> 0;
}

export function logicXor(a: number, b: number): number {
  return (a ^ b) >>> 0;
}

export function logicXnor(a: number, b: number): number {
  return (~(a ^ b)) >>> 0;
}

export function logicNot(a: number): number {
  return (~a) >>> 0;
}

export interface BaseNConversionResult {
  dec: string;
  bin: string;
  oct: string;
  hex: string;
}

export function convertAll(n: number): BaseNConversionResult {
  const u = n >>> 0;
  return { dec: toDec(u), bin: toBin(u), oct: toOct(u), hex: toHex(u) };
}
