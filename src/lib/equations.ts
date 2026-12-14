/**
 * equations.ts — turns a road network into a system of linear equations.
 *
 * Conservation of flow: at every junction, vehicles in = vehicles out, i.e.
 *
 *      Σ(inflows) − Σ(outflows) = 0
 *
 * Unknown roads become variables x1, x2, … . Known roads are plain numbers, so
 * they move to the right-hand side:
 *
 *      Σ(unknown in) − Σ(unknown out) = Σ(known out) − Σ(known in)
 *
 * Each equation is one row of the augmented matrix [A | b].
 */
import Fraction from "fraction.js";
import { OUTSIDE, type Network, type Road, roadValue } from "./network";
import { ZERO, fracLatex, varLatex } from "./format";

export interface Variable {
  index: number; // 0-based column in A
  roadId: string;
}

/** One road's contribution to a junction, kept for display and verification. */
export interface Term {
  roadId: string;
  known: boolean;
  value: Fraction | null; // known roads only (null = invalid input)
  varIndex: number; // unknown roads only, else -1
}

export interface JunctionEquation {
  junctionId: string;
  junctionName: string;
  inTerms: Term[];
  outTerms: Term[];
  /** Row of A: +1 for unknown inflow, −1 for unknown outflow. */
  coeffs: Fraction[];
  /** Right-hand side b. */
  rhs: Fraction;
}

export interface LinearSystem {
  variables: Variable[];
  equations: JunctionEquation[];
  /** Junctions with no usable roads — warned about and left out. */
  excludedJunctions: string[];
  /** Roads that cannot enter any equation (self-loops, Outside→Outside, broken ends). */
  ignoredRoads: string[];
  /** Map roadId → variable index for unknown roads. */
  varOfRoad: Map<string, number>;
}

/** Can this road take part in junction equations? */
export function isUsableRoad(r: Road, ids: Set<string>): boolean {
  if (r.from === r.to) return false; // self-loop (or Outside→Outside)
  const okEnd = (e: string) => e === OUTSIDE || ids.has(e);
  return okEnd(r.from) && okEnd(r.to);
}

export function buildSystem(net: Network): LinearSystem {
  const ids = new Set(net.junctions.map((j) => j.id));
  const usable = net.roads.filter((r) => isUsableRoad(r, ids));
  const ignoredRoads = net.roads.filter((r) => !usable.includes(r)).map((r) => r.id);

  // 1. Every unknown road becomes a variable, in the order roads were added.
  const variables: Variable[] = [];
  const varOfRoad = new Map<string, number>();
  for (const r of usable) {
    if (!r.known) {
      varOfRoad.set(r.id, variables.length);
      variables.push({ index: variables.length, roadId: r.id });
    }
  }
  const n = variables.length;

  // 2. One equation per junction that has at least one road.
  const equations: JunctionEquation[] = [];
  const excludedJunctions: string[] = [];
  for (const j of net.junctions) {
    const incoming = usable.filter((r) => r.to === j.id);
    const outgoing = usable.filter((r) => r.from === j.id);
    if (incoming.length + outgoing.length === 0) {
      excludedJunctions.push(j.id);
      continue;
    }
    const coeffs = Array.from({ length: n }, () => ZERO);
    let rhs = ZERO;
    const term = (r: Road): Term => ({
      roadId: r.id,
      known: r.known,
      value: r.known ? roadValue(r) : null,
      varIndex: r.known ? -1 : (varOfRoad.get(r.id) as number),
    });
    for (const r of incoming) {
      if (r.known) rhs = rhs.sub(roadValue(r) ?? ZERO); // known inflow → −v on the right
      else coeffs[varOfRoad.get(r.id)!] = coeffs[varOfRoad.get(r.id)!].add(1);
    }
    for (const r of outgoing) {
      if (r.known) rhs = rhs.add(roadValue(r) ?? ZERO); // known outflow → +v on the right
      else coeffs[varOfRoad.get(r.id)!] = coeffs[varOfRoad.get(r.id)!].sub(1);
    }
    equations.push({
      junctionId: j.id,
      junctionName: j.name.trim() || "(unnamed)",
      inTerms: incoming.map(term),
      outTerms: outgoing.map(term),
      coeffs,
      rhs,
    });
  }
  return { variables, equations, excludedJunctions, ignoredRoads, varOfRoad };
}

/** The augmented matrix [A | b] as a fresh 2-D array of fractions. */
export function augmentedMatrix(sys: LinearSystem): Fraction[][] {
  return sys.equations.map((e) => [...e.coeffs, e.rhs]);
}

// ---------------------------------------------------------------------------
// LaTeX rendering of equations
// ---------------------------------------------------------------------------

const termLatex = (t: Term) => (t.known ? (t.value ? fracLatex(t.value) : "\\text{?}") : varLatex(t.varIndex));

/** "400 + x_4 = x_1" — the junction rule exactly as a traffic engineer says it. */
export function balanceLatex(e: JunctionEquation): string {
  const side = (ts: Term[]) => (ts.length ? ts.map(termLatex).join(" + ") : "0");
  return `${side(e.inTerms)} = ${side(e.outTerms)}`;
}

/** "-x_1 + x_4 = -400" — the same rule rearranged into standard form. */
export function standardLatex(e: JunctionEquation): string {
  const parts: string[] = [];
  e.coeffs.forEach((c, i) => {
    if (c.equals(0)) return;
    const abs = c.abs();
    const coef = abs.equals(1) ? "" : fracLatex(abs);
    if (parts.length === 0) parts.push(`${c.s < 0n ? "-" : ""}${coef}${varLatex(i)}`);
    else parts.push(`${c.s < 0n ? "-" : "+"} ${coef}${varLatex(i)}`);
  });
  return `${parts.length ? parts.join(" ") : "0"} = ${fracLatex(e.rhs)}`;
}

/** LaTeX for an augmented matrix, optionally highlighting some rows. */
export function matrixLatex(m: Fraction[][], nVars: number, highlight: number[] = [], pivots: [number, number][] = []): string {
  if (m.length === 0) return "\\text{(no equations)}";
  const cols = `${"c".repeat(Math.max(nVars, 0))}|c`;
  const pivotSet = new Set(pivots.map(([r, c]) => `${r},${c}`));
  const body = m
    .map((row, r) =>
      row
        .map((v, c) => {
          let s = fracLatex(v);
          if (pivotSet.has(`${r},${c}`)) s = `\\boxed{${s}}`;
          if (highlight.includes(r)) s = `\\color{#2563eb}{${s}}`;
          return s;
        })
        .join(" & "),
    )
    .join(" \\\\ ");
  const header = Array.from({ length: nVars }, (_, i) => `\\scriptstyle ${varLatex(i)}`).concat(["\\scriptstyle b"]).join(" & ");
  return `\\left[\\begin{array}{${cols}} ${header} \\\\ \\hline ${body} \\end{array}\\right]`;
}
