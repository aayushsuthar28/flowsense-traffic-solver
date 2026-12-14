/**
 * solver.ts — Gaussian elimination to Reduced Row Echelon Form (RREF).
 *
 * Everything is done with fraction.js, i.e. exact rational arithmetic.
 * There is NO floating point here, so 1/3 stays 1/3 and 0.1 + 0.2 is exactly 3/10.
 *
 * Only the coefficient columns (the A part of [A | b]) are used as pivots.
 * After reduction:
 *   - rank(A)      = number of pivots
 *   - rank([A|b])  = rank(A) + 1 if some row reads 0 = c with c ≠ 0, else rank(A)
 * which is exactly what the Rouché–Capelli test in analysis.ts needs.
 *
 * Every row operation is logged as a step with a plain-English description
 * so it can be replayed in the UI during the demo.
 */
import Fraction from "fraction.js";
import { fracText as rawFracText } from "./format";

/** Fraction text with a proper minus sign for display. */
const fracText = (f: Fraction) => rawFracText(f).replace(/^-/, "−");

export type StepKind = "start" | "swap" | "scale" | "eliminate" | "done";

export interface RrefStep {
  kind: StepKind;
  /** Short operation, e.g. "R3 ← R3 − 2·R1". */
  op: string;
  /** Plain-English explanation of why. */
  description: string;
  /** Rows touched by this step (0-based), for highlighting. */
  rows: number[];
  /** Current pivot position, if any. */
  pivot?: [number, number];
  /** Snapshot of the matrix AFTER this step (omitted for very large systems). */
  matrix?: Fraction[][];
}

export interface RrefResult {
  matrix: Fraction[][];
  numVars: number;
  /** pivotCols[r] = column of the pivot in row r. */
  pivotCols: number[];
  rankA: number;
  rankAug: number;
  /** Rows that became 0 = c with c ≠ 0 (contradictions). */
  inconsistentRows: number[];
  steps: RrefStep[];
  snapshotsTruncated: boolean;
}

const R = (i: number) => `R${i + 1}`;
const clone = (m: Fraction[][]) => m.map((row) => row.slice());

/**
 * Reduce an augmented matrix [A | b] (last column = b) to RREF.
 * @param aug       rows of length numVars + 1 (not modified)
 * @param numVars   number of coefficient columns
 * @param maxSnapshotCells  memory guard: stop storing per-step matrices after this many cells
 */
export function rref(aug: Fraction[][], numVars: number, maxSnapshotCells = 400_000): RrefResult {
  const m = clone(aug);
  const rows = m.length;
  const steps: RrefStep[] = [];
  let cellsStored = 0;
  let snapshotsTruncated = false;

  // Helper that records a step and (if within budget) a copy of the matrix.
  const log = (step: Omit<RrefStep, "matrix">) => {
    const cells = rows * (numVars + 1);
    let matrix: Fraction[][] | undefined;
    if (cellsStored + cells <= maxSnapshotCells) {
      matrix = clone(m);
      cellsStored += cells;
    } else snapshotsTruncated = true;
    steps.push({ ...step, matrix });
  };

  log({ kind: "start", op: "Start", description: "The augmented matrix [A | b]: one row per junction, one column per unknown road, plus the constants b.", rows: [] });

  const pivotCols: number[] = [];
  let r = 0; // next pivot row

  for (let c = 0; c < numVars && r < rows; c++) {
    // 1. Find a row at or below r with a non-zero entry in column c.
    //    Exact arithmetic means any non-zero pivot is safe (no rounding to worry about).
    let p = -1;
    for (let i = r; i < rows; i++) {
      if (!m[i][c].equals(0)) {
        p = i;
        break;
      }
    }
    if (p === -1) continue; // no pivot here → column c will be a FREE variable

    // 2. Swap it into place.
    if (p !== r) {
      [m[p], m[r]] = [m[r], m[p]];
      log({
        kind: "swap",
        op: `${R(r)} ↔ ${R(p)}`,
        description: `Swap rows ${r + 1} and ${p + 1} so that row ${r + 1} has a non-zero entry in column x${c + 1}.`,
        rows: [r, p],
        pivot: [r, c],
      });
    }

    // 3. Scale the pivot row so the pivot becomes exactly 1.
    const pv = m[r][c];
    if (!pv.equals(1)) {
      const inv = new Fraction(1).div(pv);
      m[r] = m[r].map((v) => v.mul(inv));
      log({
        kind: "scale",
        op: `${R(r)} ← ${fracText(inv)}·${R(r)}`,
        description: `Multiply row ${r + 1} by ${fracText(inv)} so the pivot for x${c + 1} becomes 1.`,
        rows: [r],
        pivot: [r, c],
      });
    }

    // 4. Eliminate column c from EVERY other row (above and below) → RREF directly.
    for (let i = 0; i < rows; i++) {
      if (i === r) continue;
      const f = m[i][c];
      if (f.equals(0)) continue;
      m[i] = m[i].map((v, j) => v.sub(f.mul(m[r][j])));
      const abs = f.abs();
      const coef = abs.equals(1) ? "" : `${fracText(abs)}·`;
      const sign = f.s < 0n ? "+" : "−";
      log({
        kind: "eliminate",
        op: `${R(i)} ← ${R(i)} ${sign} ${coef}${R(r)}`,
        description: `Clear x${c + 1} from row ${i + 1} using the pivot row ${r + 1}.`,
        rows: [i],
        pivot: [r, c],
      });
    }

    pivotCols.push(c);
    r++;
  }

  const rankA = pivotCols.length;

  // Rows below the last pivot have all-zero coefficients. If their b is not 0
  // they say "0 = c": a contradiction.
  const inconsistentRows: number[] = [];
  for (let i = rankA; i < rows; i++) if (!m[i][numVars].equals(0)) inconsistentRows.push(i);
  const rankAug = rankA + (inconsistentRows.length > 0 ? 1 : 0);

  const zeroRows = rows - rankA - inconsistentRows.length;
  let summary = `Done. rank(A) = ${rankA}, rank([A|b]) = ${rankAug}.`;
  if (inconsistentRows.length) summary += ` Row ${inconsistentRows[0] + 1} reads 0 = ${fracText(m[inconsistentRows[0]][numVars])}, which is impossible.`;
  else if (zeroRows > 0) summary += ` ${zeroRows} row(s) became 0 = 0 (redundant equations).`;
  log({ kind: "done", op: "RREF reached", description: summary, rows: inconsistentRows });

  return { matrix: m, numVars, pivotCols, rankA, rankAug, inconsistentRows, steps, snapshotsTruncated };
}
