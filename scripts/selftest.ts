// Run the in-app self-tests from the command line: npm run test
import { runSelfTests } from "../src/lib/selftest";
import { analyze } from "../src/lib/analysis";
import { PRESETS } from "../src/lib/presets";
import { affineText } from "../src/lib/format";

const results = runSelfTests();
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}\n      expected: ${r.expected}\n      actual:   ${r.actual}`);
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (process.argv.includes("--verbose")) {
  for (const p of PRESETS) {
    const an = analyze(p.build());
    console.log(`\n== ${p.name}: ${an.status} | ${an.rankExplanation}`);
    an.solution?.forEach((a, i) => console.log(`  x${i + 1} = ${affineText(a, an.params)}`));
    an.inconsistency?.explanations.forEach((e) => console.log("  why:", e));
    an.rref?.steps.forEach((s) => console.log("  step:", s.op, "—", s.description));
  }
}
process.exit(failed ? 1 : 0);
