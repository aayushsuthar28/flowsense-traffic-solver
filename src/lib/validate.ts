/**
 * validate.ts — input checks that run BEFORE solving.
 *
 * Errors block the solver (and disable the Solve button with a reason).
 * Warnings and info notes are shown but the network is still solved.
 */
import {
  OUTSIDE,
  type Network,
  type Road,
  capacityTextOf,
  parseQuantity,
  roadCapacity,
  roadDisplayName,
  roadRoute,
  roadValue,
  valueTextOf,
} from "./network";
import { fracText } from "./format";

export type IssueLevel = "error" | "warning" | "info";
export type IssueField = "value" | "capacity" | "route";

export interface Issue {
  level: IssueLevel;
  message: string;
  roadId?: string;
  junctionId?: string;
  field?: IssueField;
}

export const LARGE_NETWORK = 50;

/** Field-level error message for a road's value / capacity / route, if any. */
export function roadFieldErrors(net: Network, r: Road): Partial<Record<IssueField, string>> {
  const errs: Partial<Record<IssueField, string>> = {};
  const ids = new Set(net.junctions.map((j) => j.id));
  if (r.from !== OUTSIDE && !ids.has(r.from)) errs.route = "Start junction no longer exists";
  else if (r.to !== OUTSIDE && !ids.has(r.to)) errs.route = "End junction no longer exists";
  else if (r.from === r.to && r.from !== OUTSIDE) errs.route = "A road can't start and end at the same junction (self-loop)";

  if (r.known) {
    const p = parseQuantity(valueTextOf(r));
    if (!p.ok) errs.value = p.error === "Value is required" ? "Enter the counted number of vehicles" : p.error;
    else if (p.value.s < 0n) errs.value = "Vehicle counts can't be negative";
  }
  const capText = capacityTextOf(r);
  if (capText.trim() !== "") {
    const p = parseQuantity(capText);
    if (!p.ok) errs.capacity = p.error;
    else if (p.value.s < 0n) errs.capacity = "Capacity can't be negative";
  }
  return errs;
}

/**
 * Connected sub-networks: groups of junctions joined by roads (either
 * direction, known or unknown). Junctions with no roads are left out.
 */
export function components(net: Network): string[][] {
  const ids = new Set(net.junctions.map((j) => j.id));
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let p = parent.get(x)!;
    while (p !== parent.get(p)) p = parent.get(p)!;
    parent.set(x, p);
    return p;
  };
  const touched = new Set<string>();
  for (const j of net.junctions) parent.set(j.id, j.id);
  for (const r of net.roads) {
    if (r.from === r.to) continue;
    if (r.from !== OUTSIDE && ids.has(r.from)) touched.add(r.from);
    if (r.to !== OUTSIDE && ids.has(r.to)) touched.add(r.to);
    if (ids.has(r.from) && ids.has(r.to)) parent.set(find(r.from), find(r.to));
  }
  const groups = new Map<string, string[]>();
  for (const j of net.junctions) {
    if (!touched.has(j.id)) continue;
    const root = find(j.id);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root)!.push(j.id);
  }
  return [...groups.values()];
}

export function validateNetwork(net: Network): Issue[] {
  const issues: Issue[] = [];

  for (const r of net.roads) {
    const name = roadDisplayName(net, r);
    const errs = roadFieldErrors(net, r);
    if (errs.route) issues.push({ level: "error", field: "route", roadId: r.id, message: `Road ${name}: ${errs.route}.` });
    if (errs.value) issues.push({ level: "error", field: "value", roadId: r.id, message: `Road ${name}: ${errs.value}.` });
    if (errs.capacity) issues.push({ level: "error", field: "capacity", roadId: r.id, message: `Road ${name}: capacity — ${errs.capacity}.` });

    if (r.from === OUTSIDE && r.to === OUTSIDE)
      issues.push({ level: "warning", roadId: r.id, message: `Road ${name} goes from Outside to Outside and touches no junction, so no equation includes it. It is ignored.` });

    // Known value above capacity: physically suspicious, but still solvable.
    if (r.known && !errs.value && !errs.capacity) {
      const v = roadValue(r);
      const cap = roadCapacity(r);
      if (v && cap && v.compare(cap) > 0)
        issues.push({ level: "warning", roadId: r.id, message: `Road ${name}: counted ${fracText(v)} vehicles but capacity is only ${fracText(cap)}.` });
    }
  }

  // Parallel roads (same from → to) are fine, but tell the user.
  const seen = new Map<string, Road[]>();
  for (const r of net.roads) {
    if (r.from === r.to) continue;
    const key = `${r.from}→${r.to}`;
    if (!seen.has(key)) seen.set(key, []);
    seen.get(key)!.push(r);
  }
  for (const group of seen.values()) {
    if (group.length > 1 && !(group[0].from === OUTSIDE || group[0].to === OUTSIDE)) {
      issues.push({
        level: "info",
        message: `${group.length} parallel roads go ${roadRoute(net, group[0])} (${group.map((g) => roadDisplayName(net, g)).join(", ")}). Each is counted separately.`,
      });
    }
  }

  // Isolated junctions are excluded from the equations.
  for (const j of net.junctions) {
    const used = net.roads.some((r) => r.from !== r.to && (r.from === j.id || r.to === j.id));
    if (!used) issues.push({ level: "warning", junctionId: j.id, message: `Junction ${j.name} has no roads, so it is left out of the equations.` });
  }

  if (net.junctions.length > LARGE_NETWORK)
    issues.push({ level: "warning", message: `Large network (${net.junctions.length} junctions). It still works, but step-by-step snapshots may be trimmed.` });

  const comps = components(net);
  if (comps.length > 1) {
    const names = comps.map((c) => c.map((id) => net.junctions.find((j) => j.id === id)?.name).join(", "));
    issues.push({
      level: "info",
      message: `The network has ${comps.length} separate sub-networks (${names.map((n) => `{${n}}`).join(", ")}). Each one is solved independently.`,
    });
  }

  return issues;
}
