/**
 * format.ts — turning exact fractions and parametric expressions into text,
 * LaTeX and decimals for display. No maths decisions are made here.
 */
import Fraction from "fraction.js";

export const ZERO = new Fraction(0);
export const ONE = new Fraction(1);

/** Exact text: "550", "-150", "1/3", "2000000025/2". */
export function fracText(f: Fraction): string {
  return f.toFraction();
}

/** Decimal for humans, at most 4 decimals ("0.3333"), integers as-is. */
export function fracDecimal(f: Fraction): string {
  if (f.d === 1n) return f.n === 0n ? "0" : (f.s < 0n ? "-" : "") + f.n.toString();
  const v = f.valueOf();
  return Number(v.toFixed(4)).toString();
}

export function isInteger(f: Fraction) {
  return f.d === 1n;
}

/** LaTeX for a fraction: 550, -150, \frac{1}{3}, -\frac{25}{2}. */
export function fracLatex(f: Fraction): string {
  if (f.d === 1n) return fracText(f);
  return `${f.s < 0n ? "-" : ""}\\frac{${f.n}}{${f.d}}`;
}

/** An affine expression  c + Σ k[i]·p[i]  in the free parameters p. */
export interface Affine {
  c: Fraction;
  k: Fraction[];
}

export const constAffine = (c: Fraction, nParams: number): Affine => ({ c, k: Array.from({ length: nParams }, () => ZERO) });

export function affineAdd(a: Affine, b: Affine): Affine {
  return { c: a.c.add(b.c), k: a.k.map((x, i) => x.add(b.k[i] ?? ZERO)) };
}
export function affineSub(a: Affine, b: Affine): Affine {
  return { c: a.c.sub(b.c), k: a.k.map((x, i) => x.sub(b.k[i] ?? ZERO)) };
}
export function affineIsZero(a: Affine): boolean {
  return a.c.equals(0) && a.k.every((x) => x.equals(0));
}
export function affineIsConstant(a: Affine): boolean {
  return a.k.every((x) => x.equals(0));
}
/** Evaluate with concrete parameter values. */
export function affineEval(a: Affine, values: Fraction[]): Fraction {
  return a.k.reduce((acc, k, i) => acc.add(k.mul(values[i] ?? ZERO)), a.c);
}

/** Text form: "400 + t", "300 - t - s", "1/2t + 3". */
export function affineText(a: Affine, params: string[]): string {
  const parts: string[] = [];
  if (!a.c.equals(0) || a.k.every((k) => k.equals(0))) parts.push(fracText(a.c));
  a.k.forEach((k, i) => {
    if (k.equals(0)) return;
    const abs = k.abs();
    const coef = abs.equals(1) ? "" : `${fracText(abs)}·`;
    const sign = k.s < 0n ? "−" : "+";
    if (parts.length === 0) parts.push(`${k.s < 0n ? "−" : ""}${coef}${params[i]}`);
    else parts.push(`${sign} ${coef}${params[i]}`);
  });
  return parts.join(" ").replace(/^-/, "−");
}

export function affineLatex(a: Affine, params: string[]): string {
  const parts: string[] = [];
  if (!a.c.equals(0) || a.k.every((k) => k.equals(0))) parts.push(fracLatex(a.c));
  a.k.forEach((k, i) => {
    if (k.equals(0)) return;
    const abs = k.abs();
    const coef = abs.equals(1) ? "" : fracLatex(abs);
    if (parts.length === 0) parts.push(`${k.s < 0n ? "-" : ""}${coef}${params[i]}`);
    else parts.push(`${k.s < 0n ? "-" : "+"} ${coef}${params[i]}`);
  });
  return parts.join(" ");
}

/** "x_{12}" style LaTeX name for variable index (0-based). */
export const varLatex = (i: number) => `x_{${i + 1}}`;
export const varText = (i: number) => `x${i + 1}`;

/** Greek-free parameter names: t, s, u, v, w, then t_6, t_7 … */
export function paramNames(n: number): string[] {
  const base = ["t", "s", "u", "v", "w"];
  return Array.from({ length: n }, (_, i) => (i < base.length ? base[i] : `t${i + 1}`));
}

export function paramLatex(name: string): string {
  const m = /^([a-z])(\d+)$/.exec(name);
  return m ? `${m[1]}_{${m[2]}}` : name;
}
