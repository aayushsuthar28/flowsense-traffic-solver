# FlowSense: City Traffic Flow Solver

**FAST Batch Entrance Hackathon · Group H · Problem: City Traffic Flow Solver**

**Live app: https://flowsense-traffic-solver.vercel.app/** (deployed on Vercel, redeploys on every push to `main`)

Traffic engineers can't count cars on every road. FlowSense uses the roads you **did** count, turns
"vehicles in = vehicles out" at every junction into a linear system, solves it **exactly** with Gaussian
elimination (fractions, never floating point), says whether there is **one**, **no**, or **infinitely many**
solutions, and then **verifies** the answer by substituting it back into every junction equation.

## Run it

- **Online:** open the live link above.
- **Locally (Node 20+):**

  ```bash
  npm install
  npm run dev           # http://localhost:5173
  npm test              # 14 acceptance + edge-case tests in the terminal
  npm run build         # production build → dist/  (what Vercel deploys)
  npm run build:single  # whole app in ONE offline HTML file → dist-single/index.html
  ```

## Tech stack

React 19 + TypeScript + Vite · Tailwind CSS + shadcn-style Radix components · React Flow (`@xyflow/react`)
for the road-network editor · **fraction.js** for exact rational arithmetic (no floating point in the solver) ·
KaTeX for equations · localStorage for saving. No backend: everything runs in the browser.

## How to demo (2 minutes)

1. **Preset 1 · Ring Road: Many Solutions** loads on first visit → amber *INFINITELY MANY (1 free variable)*,
   `x1 = 400 + t ... x4 = t`, feasible for `t ≥ 0`, redundancy insight. Drag the *t* slider: flows and edge widths update live.
2. **Preset 2 · Unique** → green, `x1 = 550, x2 = 250, x3 = 450`, every junction ✅.
3. **Preset 3 · Unbalanced City** → red, "row R4 reads 0 = 100", *total in 600 ≠ total out 700*.
4. **Preset 4 · Impossible Traffic** → maths ✅ but B→C = −150 is drawn red with a physical warning.
5. **Preset 5 · Downtown Grid** → 2 free variables, two sliders; push them until a road turns red.
6. Open **Step-by-step RREF** and click *Next* to walk through every row operation.
7. Click **Self-Tests** → 14/14 PASS, run live by the real solver.
8. Show error handling: type `abc` into a known road (field error, Solve disabled with a reason), drag a
   junction's blue dot back onto itself (self-loop blocked), import a broken JSON file (toast, work kept).

## The maths in one paragraph

Each junction gives `Σ(inflows) − Σ(outflows) = 0`. Unknown roads are variables `x1...xn` (+1 if the road
enters the junction, −1 if it leaves); counted roads move to the right-hand side. Row-reducing `[A | b]` to
RREF with exact fractions gives the ranks. If `rank(A) < rank([A|b])` some row became `0 = c`: no solution.
If both ranks equal `n`: one solution. Otherwise the `n − rank` non-pivot columns are free parameters
`t, s, ...` and every pivot variable is `x = b_r − Σ(entry)·parameter`. For a connected network one equation is
always redundant: adding all junction equations cancels every internal road, leaving
"total in = total out" for the whole city, so `rank ≤ junctions − 1`.

Why "no solution" is explained exactly: group junctions linked by **unknown** roads. A group with no unknown
road to the outside can't absorb any imbalance, so its counted inflow must equal its counted outflow. The
system is solvable **if and only if** every such group balances. FlowSense names each one that doesn't.

## Project structure

```
index.html                  Vite entry page
src/
  main.tsx                  React entry, error boundary, toasts
  App.tsx                   layout: editor | equations | results, auto-solve (300 ms debounce)
  index.css                 Tailwind + global styles
  lib/                      pure TypeScript, no React (unit-testable)
    network.ts              types (Junction, Road), exact number parsing, safe JSON import
    equations.ts            one equation per junction: Σin − Σout = 0 → augmented matrix [A | b]
    solver.ts               Gaussian elimination to RREF with fraction.js, every row op logged as a step
    analysis.ts             rank test (Rouché–Capelli), parametric solution, contradiction explanation,
                            verification, physical reality check, feasible interval for t
    validate.ts             input errors / warnings, connected sub-networks
    presets.ts              the five demo networks (also the acceptance tests)
    selftest.ts             acceptance + edge-case tests (Self-Tests dialog and `npm test`)
    format.ts · view.ts · layout.ts · storage.ts · utils.ts   display, layout and storage helpers
  state/useNetwork.ts       network state and edit actions
  components/
    editor/                 React Flow canvas, table mode, road/junction panels
    EquationsPanel.tsx      live KaTeX equations, matrix, step-by-step RREF
    ResultsPanel.tsx        verdict, flows, sliders, verification, physical checks, insights
    Dialogs.tsx             How it works, Self-tests, Save, Load
    ui/                     shadcn-style Radix components (button, card, dialog, tabs, …)
scripts/selftest.ts         runs the self-tests from the command line
public/favicon.svg          tab icon
vercel.json                 Vercel build settings (npm run build → dist/)
```

## Team

Group H, FAST Batch Entrance Hackathon.
