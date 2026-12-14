/**
 * presets.ts — demo networks. Presets 1–4 double as acceptance tests
 * (see selftest.ts): they must give exactly the results in the brief.
 */
import { OUTSIDE, type Network, type Road } from "./network";

type RoadSpec = [id: string, from: string, to: string, known: boolean, value?: number, label?: string, capacity?: number];

const road = ([id, from, to, known, value, label, capacity]: RoadSpec): Road => ({
  id,
  from,
  to,
  known,
  label: label ?? "",
  ...(value !== undefined ? { value } : {}),
  ...(capacity !== undefined ? { capacity } : {}),
});

/** Four junctions in a ring: A → B → C → D → A. */
function ring(name: string, ext: { inA: number; outB: number; inC: number; outD: number }, dToA?: number): Network {
  const J = (id: string, x: number, y: number) => ({ id, name: id, x, y });
  return {
    name,
    junctions: [J("A", 0, 0), J("B", 320, 0), J("C", 320, 260), J("D", 0, 260)],
    roads: [
      road(["inA", OUTSIDE, "A", true, ext.inA]),
      road(["outB", "B", OUTSIDE, true, ext.outB]),
      road(["inC", OUTSIDE, "C", true, ext.inC]),
      road(["outD", "D", OUTSIDE, true, ext.outD]),
      road(["AB", "A", "B", false]),
      road(["BC", "B", "C", false]),
      road(["CD", "C", "D", false]),
      dToA === undefined ? road(["DA", "D", "A", false]) : road(["DA", "D", "A", true, dToA]),
    ],
  };
}

/** 2 × 3 grid, 7 internal roads, balanced so there are 2 free variables. */
function downtown(): Network {
  const J = (id: string, x: number, y: number) => ({ id, name: id, x, y });
  return {
    name: "Downtown Grid",
    junctions: [J("A", 0, 0), J("B", 300, 0), J("C", 600, 0), J("D", 0, 260), J("E", 300, 260), J("F", 600, 260)],
    roads: [
      road(["inA", OUTSIDE, "A", true, 500]),
      road(["inD", OUTSIDE, "D", true, 300]),
      road(["inB", OUTSIDE, "B", true, 200]),
      road(["outC", "C", OUTSIDE, true, 400]),
      road(["outF", "F", OUTSIDE, true, 300]),
      road(["outE", "E", OUTSIDE, true, 300]),
      road(["AB", "A", "B", false]),
      road(["BC", "B", "C", false, undefined, undefined, 600]),
      road(["DE", "D", "E", false]),
      road(["EF", "E", "F", false]),
      road(["AD", "A", "D", false]),
      road(["BE", "B", "E", false]),
      road(["CF", "C", "F", false]),
    ],
  };
}

export interface Preset {
  id: string;
  name: string;
  description: string;
  build: () => Network;
}

export const PRESETS: Preset[] = [
  {
    id: "ring-many",
    name: "Ring Road: Many Solutions",
    description: "4 junctions, all internal roads unknown → 1 free variable.",
    build: () => ring("Ring Road: Many Solutions", { inA: 400, outB: 300, inC: 200, outD: 300 }),
  },
  {
    id: "ring-unique",
    name: "Ring Road: Unique",
    description: "Counting D→A = 150 pins every flow down.",
    build: () => ring("Ring Road: Unique", { inA: 400, outB: 300, inC: 200, outD: 300 }, 150),
  },
  {
    id: "unbalanced",
    name: "Unbalanced City: No Solution",
    description: "600 vehicles enter but 700 leave.",
    build: () => ring("Unbalanced City: No Solution", { inA: 400, outB: 300, inC: 200, outD: 400 }),
  },
  {
    id: "negative",
    name: "Impossible Traffic: Negative Flow",
    description: "Maths works, but B→C would run backwards.",
    build: () => ring("Impossible Traffic: Negative Flow", { inA: 400, outB: 700, inC: 600, outD: 300 }, 150),
  },
  {
    id: "downtown",
    name: "Downtown Grid",
    description: "6 junctions, 7 unknown roads → 2 free variables (sliders).",
    build: downtown,
  },
];

export const presetById = (id: string) => PRESETS.find((p) => p.id === id);
