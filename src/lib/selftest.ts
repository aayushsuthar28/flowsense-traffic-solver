/**
 * selftest.ts — acceptance + edge-case tests that run live in the browser
 * ("Run Self-Tests" button) and from the command line (npm run test).
 */
import Fraction from "fraction.js";
import { OUTSIDE, type Network } from "./network";
import { PRESETS } from "./presets";
import { analyze, physicalCheck, verify, type Analysis } from "./analysis";
import { affineEval, affineText, fracText } from "./format";

export interface TestResult {
  name: string;
  expected: string;
  actual: string;
  pass: boolean;
}

const preset = (id: string) => PRESETS.find((p) => p.id === id)!.build();

/** "x1 = 400 + t, x2 = …" for the unknown roads, in variable order. */
function solutionText(an: Analysis): string {
  if (!an.solution) return "—";
  return an.solution.map((a, i) => `x${i + 1} = ${affineText(a, an.params)}`).join(", ");
}

const allVerified = (an: Analysis, sample = an.defaultSample) => {
  const rows = verify(an, sample);
  return rows.length > 0 && rows.every((r) => r.symbolicOk && r.sampleOk);
};

function check(name: string, expected: string, run: () => { actual: string; pass: boolean }): TestResult {
  try {
    const { actual, pass } = run();
    return { name, expected, actual, pass };
  } catch (e) {
    return { name, expected, actual: `Crashed: ${(e as Error).message}`, pass: false };
  }
}

export function runSelfTests(): TestResult[] {
  const results: TestResult[] = [];

  results.push(
    check("Preset 1 · Ring Road: Many Solutions", "INFINITE, 1 free var; x1 = 400 + t, x2 = 100 + t, x3 = 300 + t, x4 = t; t ≥ 0; redundancy insight", () => {
      const an = analyze(preset("ring-many"));
      const sol = solutionText(an);
      const f = an.feasibility;
      const range = f ? `${f.lo ? fracText(f.lo) : "−∞"} ≤ t ≤ ${f.hi ? fracText(f.hi) : "∞"}` : "none";
      const pass =
        an.status === "infinite" &&
        an.params.length === 1 &&
        sol === "x1 = 400 + t, x2 = 100 + t, x3 = 300 + t, x4 = t" &&
        !!f && f.feasible && f.lo?.equals(0) === true && f.hi === null &&
        an.redundancy?.redundant === 1 &&
        allVerified(an);
      return { actual: `${an.status.toUpperCase()}, ${an.params.length} free; ${sol}; ${range}; redundant=${an.redundancy?.redundant ?? 0}`, pass };
    }),
  );

  results.push(
    check("Preset 2 · Ring Road: Unique", "UNIQUE; x1 = 550, x2 = 250, x3 = 450; all junctions ✅", () => {
      const an = analyze(preset("ring-unique"));
      const sol = solutionText(an);
      const pass = an.status === "unique" && sol === "x1 = 550, x2 = 250, x3 = 450" && allVerified(an);
      return { actual: `${an.status.toUpperCase()}; ${sol}; verified=${allVerified(an)}`, pass };
    }),
  );

  results.push(
    check("Preset 3 · Unbalanced City", "NO SOLUTION; total in 600 ≠ total out 700", () => {
      const an = analyze(preset("unbalanced"));
      const why = an.inconsistency?.explanations.join(" ") ?? "";
      const pass = an.status === "none" && why.includes("(600)") && why.includes("(700)");
      return { actual: `${an.status.toUpperCase()}; ${why.slice(0, 90)}…`, pass };
    }),
  );

  results.push(
    check("Preset 4 · Impossible Traffic", "UNIQUE; x1 = 550, x2 = −150, x3 = 450; verified ✅; warning on B→C", () => {
      const net = preset("negative");
      const an = analyze(net);
      const sol = solutionText(an);
      const warn = physicalCheck(net, an, an.defaultSample);
      const pass =
        an.status === "unique" && sol === "x1 = 550, x2 = −150, x3 = 450" && allVerified(an) &&
        warn.length === 1 && warn[0].roadId === "BC" && warn[0].kind === "negative";
      return { actual: `${an.status.toUpperCase()}; ${sol}; verified=${allVerified(an)}; warnings on ${warn.map((w) => w.roadId).join(",") || "none"}`, pass };
    }),
  );

  results.push(
    check("Preset 5 · Downtown Grid", "INFINITE, 2 free variables (t, s); verified ✅", () => {
      const an = analyze(preset("downtown"));
      const sample = [new Fraction(50), new Fraction(80)];
      const pass = an.status === "infinite" && an.params.length === 2 && allVerified(an, sample);
      return { actual: `${an.status.toUpperCase()}, ${an.params.length} free; ${solutionText(an)}`, pass };
    }),
  );

  // ----------------------------- edge cases -----------------------------
  results.push(
    check("Edge · Empty network", "Status EMPTY, no crash", () => {
      const an = analyze({ junctions: [], roads: [] });
      return { actual: an.status.toUpperCase(), pass: an.status === "empty" };
    }),
  );

  results.push(
    check("Edge · Junction with no roads", "Warning, junction excluded; rest still UNIQUE", () => {
      const net = preset("ring-unique");
      net.junctions.push({ id: "E", name: "E", x: 600, y: 100 });
      const an = analyze(net);
      const warned = an.issues.some((i) => i.junctionId === "E" && i.level === "warning");
      const excluded = an.system.excludedJunctions.includes("E");
      return { actual: `${an.status.toUpperCase()}; warned=${warned}; excluded=${excluded}; equations=${an.system.equations.length}`, pass: an.status === "unique" && warned && excluded && an.system.equations.length === 4 };
    }),
  );

  results.push(
    check("Edge · All roads known & consistent", "Fully determined (verification only), all ✅", () => {
      const net = preset("ring-unique");
      for (const r of net.roads) if (!r.known) Object.assign(r, { known: true, value: { AB: 550, BC: 250, CD: 450 }[r.id as "AB"] });
      const an = analyze(net);
      return { actual: `${an.status.toUpperCase()}; verified=${allVerified(an)}`, pass: an.status === "determined" && allVerified(an) };
    }),
  );

  results.push(
    check("Edge · All roads known & inconsistent", "NO SOLUTION, unbalanced junction named", () => {
      const net = preset("ring-unique");
      for (const r of net.roads) if (!r.known) Object.assign(r, { known: true, value: { AB: 550, BC: 250, CD: 999 }[r.id as "AB"] });
      const an = analyze(net);
      const rows = verify(an, []);
      const bad = rows.filter((r) => !r.sampleOk).map((r) => r.junction).join(",");
      return { actual: `${an.status.toUpperCase()}; unbalanced: ${bad}`, pass: an.status === "none" && bad === "C,D" };
    }),
  );

  results.push(
    check("Edge · Single road Outside → Outside", "Warning, road ignored, no crash", () => {
      const net: Network = { junctions: [], roads: [{ id: "r", from: OUTSIDE, to: OUTSIDE, label: "Bypass", known: false }] };
      const an = analyze(net);
      const warned = an.issues.some((i) => i.roadId === "r" && i.level === "warning");
      return { actual: `${an.status.toUpperCase()}; warned=${warned}`, pass: an.status === "empty" && warned };
    }),
  );

  results.push(
    check("Edge · Large (1e9) + fractional (12.5) inputs", "x1 = 2000000025/2 exactly (1,000,000,012.5)", () => {
      const net: Network = {
        junctions: [{ id: "A", name: "A", x: 0, y: 0 }],
        roads: [
          { id: "big", from: OUTSIDE, to: "A", label: "", known: true, valueText: "1e9" },
          { id: "frac", from: OUTSIDE, to: "A", label: "", known: true, value: 12.5 },
          { id: "out", from: "A", to: OUTSIDE, label: "", known: false },
        ],
      };
      const an = analyze(net);
      const v = an.solution ? affineEval(an.solution[0], []) : null;
      return { actual: `${an.status.toUpperCase()}; x1 = ${v ? fracText(v) : "—"}`, pass: an.status === "unique" && !!v && v.equals(new Fraction(2000000025n, 2n)) };
    }),
  );

  results.push(
    check("Edge · 0.1 + 0.2 stays exact", "x1 = 3/10 (floating point would give 0.30000000000000004)", () => {
      const net: Network = {
        junctions: [{ id: "A", name: "A", x: 0, y: 0 }],
        roads: [
          { id: "a", from: OUTSIDE, to: "A", label: "", known: true, value: 0.1 },
          { id: "b", from: OUTSIDE, to: "A", label: "", known: true, value: 0.2 },
          { id: "o", from: "A", to: OUTSIDE, label: "", known: false },
        ],
      };
      const an = analyze(net);
      const v = an.solution ? affineEval(an.solution[0], []) : null;
      return { actual: `x1 = ${v ? fracText(v) : "—"}`, pass: !!v && v.equals(new Fraction(3, 10)) };
    }),
  );

  results.push(
    check("Edge · Invalid input blocks solving", "Status INVALID with field errors (blank, text, negative, self-loop)", () => {
      const net: Network = {
        junctions: [{ id: "A", name: "A", x: 0, y: 0 }, { id: "B", name: "B", x: 100, y: 0 }],
        roads: [
          { id: "blank", from: OUTSIDE, to: "A", label: "", known: true, valueText: "" },
          { id: "text", from: "A", to: "B", label: "", known: true, valueText: "abc" },
          { id: "neg", from: "B", to: OUTSIDE, label: "", known: true, value: -5 },
          { id: "loop", from: "A", to: "A", label: "", known: false },
        ],
      };
      const an = analyze(net);
      const errs = an.issues.filter((i) => i.level === "error").map((i) => i.roadId).sort().join(",");
      return { actual: `${an.status.toUpperCase()}; errors on ${errs}`, pass: an.status === "invalid" && errs === "blank,loop,neg,text" };
    }),
  );

  results.push(
    check("Edge · Disconnected sub-networks", "Each solved separately and noted", () => {
      const a = preset("ring-unique");
      const net: Network = {
        junctions: [...a.junctions, { id: "X", name: "X", x: 700, y: 0 }],
        roads: [...a.roads, { id: "inX", from: OUTSIDE, to: "X", label: "", known: true, value: 80 }, { id: "outX", from: "X", to: OUTSIDE, label: "", known: false }],
      };
      const an = analyze(net);
      const comp = an.components.map((c) => `${c.junctionNames.join("")}:${c.status}`).join(" | ");
      return { actual: `${an.status.toUpperCase()}; ${comp}`, pass: an.status === "unique" && an.components.length === 2 && an.issues.some((i) => i.message.includes("separate sub-networks")) };
    }),
  );

  return results;
}
