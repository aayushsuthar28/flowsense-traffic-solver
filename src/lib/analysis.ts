/**
 * analysis.ts — everything that happens after RREF:
 *
 *   1. CLASSIFY with ranks (Rouché–Capelli theorem)
 *        rank(A) < rank([A|b])               → NO solution
 *        rank(A) = rank([A|b]) = #unknowns   → exactly ONE solution
 *        rank(A) = rank([A|b]) < #unknowns   → INFINITELY many (free variables)
 *   2. Write the solution, in parametric form when there are free variables
 *        x_pivot = b_r − Σ (entry in free column) · parameter
 *   3. EXPLAIN contradictions and redundancy in plain English
 *   4. VERIFY by substituting back into every original junction equation
 *   5. PHYSICAL REALITY CHECK: negative flows, capacities, feasible range of t
 *
 * All arithmetic is exact (fraction.js).
 */
import Fraction from "fraction.js";
import { OUTSIDE, type Network, type Road, roadCapacity, roadDisplayName, roadRoute, roadValue } from "./network";
import { augmentedMatrix, buildSystem, type LinearSystem } from "./equations";
import { rref, type RrefResult } from "./solver";
import { type Issue, components, validateNetwork } from "./validate";
import {
  type Affine,
  ZERO,
  affineAdd,
  affineEval,
  affineIsConstant,
  affineIsZero,
  affineSub,
  affineText,
  constAffine,
  fracText,
  fracText as rawFracText,
  paramNames,
  varText,
} from "./format";

export type Status = "invalid" | "empty" | "determined" | "unique" | "infinite" | "none";

export interface ComponentInfo {
  junctionNames: string[];
  status: Status;
  unknowns: number;
  rankA: number;
  freeVars: number;
}

export interface Inconsistency {
  /** Row of the RREF matrix that reads 0 = value. */
  row: number;
  value: Fraction;
  /** Plain-English reasons, one per unbalanced group of junctions. */
  explanations: string[];
}

export interface Redundancy {
  equations: number;
  rank: number;
  redundant: number;
  message: string;
}

/** Feasible interval for a single free parameter (null bound = unbounded). */
export interface Feasibility {
  param: string;
  lo: Fraction | null;
  hi: Fraction | null;
  feasible: boolean;
  /** Which road sets each bound, for the explanation. */
  loReason?: string;
  hiReason?: string;
  /** Min / max flow on each road over the feasible interval. */
  ranges: { roadId: string; min: Fraction | null; max: Fraction | null }[];
}

export interface Analysis {
  status: Status;
  issues: Issue[];
  system: LinearSystem;
  rref: RrefResult | null;
  /** Free-parameter names (t, s, …) and which variable each one is. */
  params: string[];
  freeVars: number[];
  /** Expression for every variable (index = variable index), or null if no solution. */
  solution: Affine[] | null;
  /** Expression for every usable road (known roads are constants). */
  flows: Record<string, Affine>;
  inconsistency: Inconsistency | null;
  redundancy: Redundancy | null;
  components: ComponentInfo[];
  feasibility: Feasibility | null;
  /** Parameter values used for the sample verification. */
  defaultSample: Fraction[];
  headline: string;
  rankExplanation: string;
}

// ---------------------------------------------------------------------------
// Classification helper (used for the whole system and for each sub-network)
// ---------------------------------------------------------------------------

function classify(res: RrefResult, numVars: number, numEq: number): Status {
  if (numEq === 0 && numVars === 0) return "empty";
  if (res.rankA < res.rankAug) return "none";
  if (numVars === 0) return "determined";
  if (res.rankA === numVars) return "unique";
  return "infinite";
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

export function analyze(net: Network): Analysis {
  const issues = validateNetwork(net);
  const system = buildSystem(net);
  const base: Analysis = {
    status: "empty",
    issues,
    system,
    rref: null,
    params: [],
    freeVars: [],
    solution: null,
    flows: {},
    inconsistency: null,
    redundancy: null,
    components: [],
    feasibility: null,
    defaultSample: [],
    headline: "",
    rankExplanation: "",
  };

  const errors = issues.filter((i) => i.level === "error");
  if (errors.length) {
    return { ...base, status: "invalid", headline: `Fix ${errors.length} input error${errors.length > 1 ? "s" : ""} to solve.` };
  }

  const n = system.variables.length;
  const m = system.equations.length;
  if (m === 0 && n === 0) {
    return { ...base, status: "empty", headline: net.junctions.length ? "No junction has any roads yet — nothing to solve." : "Nothing to solve yet." };
  }

  // ---- 1. Row-reduce [A | b] and classify by rank --------------------------------
  const res = rref(augmentedMatrix(system), n);
  const status = classify(res, n, m);

  const rankExplanation =
    status === "none"
      ? `rank(A) = ${res.rankA} < rank([A|b]) = ${res.rankAug} → the system is inconsistent.`
      : status === "determined"
        ? `There are no unknown roads; rank([A|b]) = ${res.rankAug} = rank(A) = 0, so every equation is just a check.`
        : status === "unique"
          ? `rank(A) = rank([A|b]) = ${res.rankA} = number of unknowns (${n}) → exactly one solution.`
          : `rank(A) = rank([A|b]) = ${res.rankA} < number of unknowns (${n}) → ${n - res.rankA} free variable${n - res.rankA > 1 ? "s" : ""}, infinitely many solutions.`;

  // ---- 2. Parametric solution ---------------------------------------------------
  // Free variables only make sense when a solution exists.
  const pivotSet = new Set(res.pivotCols);
  const hasSolution = status === "unique" || status === "infinite";
  const freeVars = hasSolution ? Array.from({ length: n }, (_, i) => i).filter((i) => !pivotSet.has(i)) : [];
  const params = paramNames(freeVars.length);
  const k = params.length;

  let solution: Affine[] | null = null;
  if (hasSolution) {
    solution = Array.from({ length: n }, () => constAffine(ZERO, k));
    // Free variable j is simply its own parameter.
    freeVars.forEach((v, j) => {
      const a = constAffine(ZERO, k);
      a.k[j] = new Fraction(1);
      solution![v] = a;
    });
    // Pivot row r says:  x_c + Σ R[r][f]·x_f = b_r   ⇒   x_c = b_r − Σ R[r][f]·p_f
    res.pivotCols.forEach((c, r) => {
      const row = res.matrix[r];
      solution![c] = {
        c: row[n],
        k: freeVars.map((f) => row[f].neg()),
      };
    });
  }

  // Flow on every usable road (known roads are constants).
  const flows: Record<string, Affine> = {};
  const ids = new Set(net.junctions.map((j) => j.id));
  for (const r of net.roads) {
    if (r.from === r.to || !(r.from === OUTSIDE || ids.has(r.from)) || !(r.to === OUTSIDE || ids.has(r.to))) continue;
    if (r.known) flows[r.id] = constAffine(roadValue(r) ?? ZERO, k);
    else if (solution) flows[r.id] = solution[system.varOfRoad.get(r.id)!];
  }

  // ---- 3a. Explain a contradiction ------------------------------------------------
  let inconsistency: Inconsistency | null = null;
  if (status === "none") {
    const row = res.inconsistentRows[0];
    inconsistency = { row, value: res.matrix[row][n], explanations: explainContradiction(net, system) };
  }

  // ---- 3b. Redundant equations --------------------------------------------------------
  let redundancy: Redundancy | null = null;
  if (status !== "none" && res.rankA < m && n > 0) {
    const red = m - res.rankA;
    redundancy = {
      equations: m,
      rank: res.rankA,
      redundant: red,
      message:
        `${m} junction equations but rank(A) = ${res.rankA}, so ${red} equation${red > 1 ? "s are" : " is"} redundant. ` +
        `Adding up all junction equations of a connected network cancels every internal road (each one leaves one junction and enters another), ` +
        `so the last equation always follows from the others: rank ≤ junctions − 1. It's not missing data — it's conservation of traffic for the whole city.`,
    };
  }

  // ---- 3c. Each connected sub-network on its own ---------------------------------
  const comps = componentInfo(net, system);

  // ---- 5. Feasible interval for exactly one free parameter --------------------------
  let feasibility: Feasibility | null = null;
  if (status === "infinite" && k === 1) feasibility = oneParamFeasibility(net, flows, params[0]);

  // Sample values for the numeric verification.
  let defaultSample = Array.from({ length: k }, () => ZERO);
  if (feasibility && feasibility.feasible) {
    const { lo, hi } = feasibility;
    if (lo && hi) defaultSample = [lo.add(hi).div(2).floor().compare(lo) >= 0 ? lo.add(hi).div(2).floor() : lo];
    else if (lo) defaultSample = [lo.add(100)];
    else if (hi) defaultSample = [hi];
  } else if (k > 1) {
    defaultSample = multiParamDefaults(flows, k).values;
  }

  const headline = {
    none: "No solution — the traffic counts contradict each other.",
    determined: "Fully determined — there are no unknown roads, so this is a verification only.",
    unique: "Exactly one solution — every unknown road has a single value.",
    infinite: `Infinitely many solutions — ${k} free variable${k > 1 ? "s" : ""} (${params.join(", ")}). The counted roads can't pin down every flow.`,
    empty: "Nothing to solve yet.",
    invalid: "",
  }[status];

  return {
    ...base,
    status,
    rref: res,
    params,
    freeVars,
    solution,
    flows,
    inconsistency,
    redundancy,
    components: comps,
    feasibility,
    defaultSample,
    headline,
    rankExplanation,
  };
}

// ---------------------------------------------------------------------------
// Contradiction explanation
// ---------------------------------------------------------------------------

/**
 * Why is the system inconsistent? Exact characterisation:
 * group junctions that are linked by UNKNOWN internal roads. If a group has no
 * unknown road leaving the network, adding its equations cancels every unknown,
 * leaving   (known traffic into the group) = (known traffic out of the group).
 * The system has a solution exactly when every such "closed" group balances,
 * so each unbalanced group is a reason for "no solution".
 */
function explainContradiction(net: Network, system: LinearSystem): string[] {
  const inSystem = new Set(system.equations.map((e) => e.junctionId));
  const parent = new Map<string, string>();
  for (const id of inSystem) parent.set(id, id);
  const find = (x: string): string => (parent.get(x) === x ? x : find(parent.get(x)!));
  const usable = net.roads.filter((r) => r.from !== r.to && (r.from === OUTSIDE || inSystem.has(r.from)) && (r.to === OUTSIDE || inSystem.has(r.to)));
  for (const r of usable) if (!r.known && r.from !== OUTSIDE && r.to !== OUTSIDE) parent.set(find(r.from), find(r.to));

  const groups = new Map<string, string[]>();
  for (const id of inSystem) {
    const g = find(id);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(id);
  }
  const allComps = components(net);
  const out: string[] = [];
  for (const members of groups.values()) {
    const S = new Set(members);
    // A group with an unknown road to/from Outside can always absorb a difference.
    if (usable.some((r) => !r.known && (S.has(r.from) || S.has(r.to)) && (r.from === OUTSIDE || r.to === OUTSIDE))) continue;
    let inflow = ZERO;
    let outflow = ZERO;
    for (const r of usable) {
      if (!r.known) continue;
      const fromIn = S.has(r.from);
      const toIn = S.has(r.to);
      if (toIn && !fromIn) inflow = inflow.add(roadValue(r) ?? ZERO);
      if (fromIn && !toIn) outflow = outflow.add(roadValue(r) ?? ZERO);
    }
    if (inflow.equals(outflow)) continue;
    const names = members.map((id) => net.junctions.find((j) => j.id === id)?.name ?? id);
    const diff = outflow.sub(inflow);
    const tail = diff.s > 0n
      ? ` ${fracText(diff)} vehicles would have to appear from nowhere.`
      : ` ${fracText(diff.abs())} vehicles would have to vanish.`;
    const wholeNetwork = allComps.length === 1 && members.length === inSystem.size;
    const wholeComponent = allComps.some((c) => c.length === members.length && c.every((id) => S.has(id)));
    if (members.length === 1)
      out.push(`Junction ${names[0]}: all its roads are known, but traffic in (${fracText(inflow)}) ≠ traffic out (${fracText(outflow)}).${tail}`);
    else if (wholeNetwork)
      out.push(`Total traffic entering the network (${fracText(inflow)}) ≠ total leaving (${fracText(outflow)}). Internal roads only move cars around, so no choice of unknown flows can fix this.${tail}`);
    else if (wholeComponent)
      out.push(`In the sub-network {${names.join(", ")}}, traffic entering (${fracText(inflow)}) ≠ traffic leaving (${fracText(outflow)}).${tail}`);
    else
      out.push(`Junctions {${names.join(", ")}} are linked only by unknown roads, and the counted traffic entering this group (${fracText(inflow)}) ≠ counted traffic leaving it (${fracText(outflow)}).${tail}`);
  }
  if (out.length === 0) out.push("The counted roads contradict each other (a row reduced to 0 = c with c ≠ 0).");
  return out;
}

// ---------------------------------------------------------------------------
// Sub-networks
// ---------------------------------------------------------------------------

function componentInfo(net: Network, system: LinearSystem): ComponentInfo[] {
  const comps = components(net);
  if (comps.length <= 1) return [];
  return comps.map((ids) => {
    const S = new Set(ids);
    const rows = system.equations.filter((e) => S.has(e.junctionId));
    // Variables that appear in this component's equations.
    const cols = system.variables.map((v) => v.index).filter((c) => rows.some((e) => !e.coeffs[c].equals(0)));
    const sub = rows.map((e) => [...cols.map((c) => e.coeffs[c]), e.rhs]);
    const res = rref(sub, cols.length, 0);
    return {
      junctionNames: ids.map((id) => net.junctions.find((j) => j.id === id)?.name ?? id),
      status: classify(res, cols.length, rows.length),
      unknowns: cols.length,
      rankA: res.rankA,
      freeVars: cols.length - res.rankA,
    };
  });
}

// ---------------------------------------------------------------------------
// Verification (step 4)
// ---------------------------------------------------------------------------

export interface VerificationRow {
  junctionId: string;
  junction: string;
  inflow: Affine;
  outflow: Affine;
  /** Inflow − outflow cancels to exactly 0 for EVERY parameter value. */
  symbolicOk: boolean;
  inSample: Fraction;
  outSample: Fraction;
  sampleOk: boolean;
}

/**
 * Substitute the solution back into every ORIGINAL junction equation.
 * For parametric solutions the check is symbolic (coefficients of t, s, …
 * must cancel exactly) and also numeric at the given sample point.
 */
export function verify(an: Analysis, sample: Fraction[]): VerificationRow[] {
  const canVerify = an.solution !== null || an.status === "determined" || (an.status === "none" && an.system.variables.length === 0);
  if (!canVerify) return [];
  const k = an.params.length;
  return an.system.equations.map((e) => {
    const sum = (terms: typeof e.inTerms) => terms.reduce((acc, t) => affineAdd(acc, an.flows[t.roadId] ?? constAffine(ZERO, k)), constAffine(ZERO, k));
    const inflow = sum(e.inTerms);
    const outflow = sum(e.outTerms);
    const inSample = affineEval(inflow, sample);
    const outSample = affineEval(outflow, sample);
    return {
      junctionId: e.junctionId,
      junction: e.junctionName,
      inflow,
      outflow,
      symbolicOk: affineIsZero(affineSub(inflow, outflow)),
      inSample,
      outSample,
      sampleOk: inSample.equals(outSample),
    };
  });
}

// ---------------------------------------------------------------------------
// Physical reality check (step 5)
// ---------------------------------------------------------------------------

export interface PhysicalWarning {
  roadId: string;
  kind: "negative" | "capacity";
  message: string;
}

/** Check every road at the given parameter values: negative flows and capacity. */
export function physicalCheck(net: Network, an: Analysis, sample: Fraction[]): PhysicalWarning[] {
  const out: PhysicalWarning[] = [];
  const fracText = (f: Fraction) => rawFracText(f).replace(/^-/, "−");
  for (const r of net.roads) {
    const a = an.flows[r.id];
    if (!a || r.known) continue; // known roads are checked by validation
    const v = affineEval(a, sample);
    const name = `${roadDisplayName(net, r)} (${varText(an.system.varOfRoad.get(r.id)!)})`;
    const at = affineIsConstant(a) ? "" : ` at ${an.params.map((p, i) => `${p} = ${fracText(sample[i])}`).join(", ")}`;
    if (v.s < 0n)
      out.push({
        roadId: r.id,
        kind: "negative",
        message: `Mathematically valid, but road ${name} would need ${fracText(v)} vehicles${at} — traffic going the wrong way. Physically impossible for a one-way road.`,
      });
    const cap = roadCapacity(r);
    if (cap && v.compare(cap) > 0)
      out.push({ roadId: r.id, kind: "capacity", message: `Road ${name} would carry ${fracText(v)} vehicles${at}, above its capacity of ${fracText(cap)}.` });
  }
  return out;
}

/**
 * One free parameter t: every road flow is  c + k·t.  Each road gives
 *     c + k·t ≥ 0          (no wrong-way traffic)
 *     c + k·t ≤ capacity   (if a capacity is set)
 * Each inequality is a bound on t; intersecting them gives the exact interval.
 */
export function oneParamFeasibility(net: Network, flows: Record<string, Affine>, param: string): Feasibility {
  let lo: Fraction | null = null;
  let hi: Fraction | null = null;
  let loReason: string | undefined;
  let hiReason: string | undefined;
  let feasible = true;

  const tighten = (bound: Fraction, isLower: boolean, reason: string) => {
    if (isLower) {
      if (lo === null || bound.compare(lo) > 0) [lo, loReason] = [bound, reason];
    } else if (hi === null || bound.compare(hi) < 0) [hi, hiReason] = [bound, reason];
  };

  const roads = net.roads.filter((r) => flows[r.id]);
  for (const r of roads) {
    const { c, k: [k] } = flows[r.id];
    const name = roadDisplayName(net, r);
    // c + k t ≥ 0
    if (k.equals(0)) {
      if (c.s < 0n) feasible = false;
    } else if (k.s > 0n) tighten(c.neg().div(k), true, `${name} ≥ 0`);
    else tighten(c.neg().div(k), false, `${name} ≥ 0`);
    // c + k t ≤ cap
    const cap = r.known ? null : roadCapacity(r);
    if (cap) {
      if (k.equals(0)) {
        if (c.compare(cap) > 0) feasible = false;
      } else if (k.s > 0n) tighten(cap.sub(c).div(k), false, `${name} ≤ capacity ${fracText(cap)}`);
      else tighten(cap.sub(c).div(k), true, `${name} ≤ capacity ${fracText(cap)}`);
    }
  }
  const L = lo as Fraction | null;
  const H = hi as Fraction | null;
  if (L && H && L.compare(H) > 0) feasible = false;

  // Min / max of each road over [lo, hi]: a linear function peaks at an end.
  const ranges = roads.map((r) => {
    const { c, k: [k] } = flows[r.id];
    if (k.equals(0)) return { roadId: r.id, min: c, max: c };
    const atLo = L ? c.add(k.mul(L)) : null; // null = unbounded
    const atHi = H ? c.add(k.mul(H)) : null;
    return k.s > 0n ? { roadId: r.id, min: atLo, max: atHi } : { roadId: r.id, min: atHi, max: atLo };
  });
  return { param, lo: L, hi: H, feasible, loReason, hiReason, ranges };
}

/**
 * Slider ranges for 2+ free parameters. Each parameter is itself a road flow,
 * so it starts at 0; the upper end uses any single-parameter bound we can
 * read off (e.g. x4 = 300 − s ⇒ s ≤ 300), else the largest constant in sight.
 */
export function multiParamDefaults(flows: Record<string, Affine>, k: number): { max: number[]; values: Fraction[] } {
  const all = Object.values(flows);
  const biggest = Math.max(100, ...all.map((a) => Math.abs(a.c.valueOf())));
  const max = Array.from({ length: k }, (_, i) => {
    let best: number | null = null;
    for (const a of all) {
      const onlyI = a.k.every((x, j) => j === i || x.equals(0));
      if (onlyI && a.k[i].s < 0n && a.c.s > 0n) {
        const b = a.c.div(a.k[i].neg()).valueOf();
        best = best === null ? b : Math.min(best, b);
      }
    }
    return Math.ceil(best ?? biggest);
  });
  // Start the sliders at a quarter of their range if that keeps every road ≥ 0
  // (a more interesting demo than all zeros); otherwise start at 0.
  const quarter = max.map((m) => new Fraction(Math.floor(m / 4)));
  const ok = all.every((a) => affineEval(a, quarter).s >= 0n);
  return { max, values: ok ? quarter : Array.from({ length: k }, () => ZERO) };
}

// ---------------------------------------------------------------------------
// Small helpers for the UI
// ---------------------------------------------------------------------------

export function roadStatusLabel(r: Road, a: Affine | undefined, sample: Fraction[]): "Known" | "Solved" | "Free" | "Depends" | "Negative" | "—" {
  if (!a) return "—";
  if (r.known) return "Known";
  const v = affineEval(a, sample);
  if (v.s < 0n) return "Negative";
  if (affineIsConstant(a)) return "Solved";
  const nonzero = a.k.filter((x) => !x.equals(0)).length;
  return nonzero === 1 && a.c.equals(0) && a.k.some((x) => x.equals(1)) ? "Free" : "Depends";
}

/** CSV export of the results table. */
export function resultsCsv(net: Network, an: Analysis, sample: Fraction[]): string {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [["Road", "From", "To", "Known", "Variable", "Flow (exact)", "Flow at sample", "Decimal", "Capacity", "Status"].join(",")];
  for (const r of net.roads) {
    const a = an.flows[r.id];
    const varIdx = an.system.varOfRoad.get(r.id);
    const v = a ? affineEval(a, sample) : null;
    lines.push(
      [
        roadDisplayName(net, r),
        roadRoute(net, r).split(" → ")[0],
        roadRoute(net, r).split(" → ")[1],
        r.known ? "yes" : "no",
        varIdx === undefined ? "" : varText(varIdx),
        a ? affineText(a, an.params) : "",
        v ? fracText(v) : "",
        v ? String(v.valueOf()) : "",
        roadCapacity(r) ? fracText(roadCapacity(r)!) : "",
        roadStatusLabel(r, a, sample),
      ]
        .map(esc)
        .join(","),
    );
  }
  lines.push("");
  lines.push(`Status,${esc(an.status.toUpperCase())}`);
  lines.push(`Summary,${esc(an.headline)}`);
  if (an.params.length) lines.push(`Sample,${esc(an.params.map((p, i) => `${p}=${fracText(sample[i])}`).join(" "))}`);
  return lines.join("\n");
}
