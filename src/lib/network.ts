/**
 * network.ts — the data model for a road network.
 *
 * A network is a set of junctions (intersections) and directed roads.
 * Roads that enter or leave the city use the special endpoint "OUTSIDE".
 * Every road is either KNOWN (we counted its traffic) or UNKNOWN (the solver
 * must work out its flow).
 */
import Fraction from "fraction.js";

/** Special endpoint id for roads that enter or leave the network. */
export const OUTSIDE = "OUTSIDE";

export interface Junction {
  id: string;
  name: string;
  x: number;
  y: number;
}

export interface Road {
  id: string;
  /** Junction id or OUTSIDE */
  from: string;
  /** Junction id or OUTSIDE */
  to: string;
  label: string;
  known: boolean;
  /** Counted vehicles/hour (only meaningful when known = true). */
  value?: number;
  /** Optional maximum vehicles/hour the road can carry. */
  capacity?: number;
  /**
   * Raw text the user typed for value / capacity. Kept so that invalid input
   * (blank, "abc", "-5") can be shown as a field error instead of being lost,
   * and so that exact inputs such as "1/3" are preserved.
   */
  valueText?: string;
  capacityText?: string;
  /**
   * Where the small In/Out stub of an external road sits, as an offset from
   * its junction (so it follows the junction when the junction is moved).
   * Optional: when missing, the stub is placed automatically.
   */
  stubDx?: number;
  stubDy?: number;
}

export interface Network {
  name?: string;
  junctions: Junction[];
  roads: Road[];
}

export const emptyNetwork = (): Network => ({ name: "Untitled network", junctions: [], roads: [] });

export const isExternal = (r: Road) => r.from === OUTSIDE || r.to === OUTSIDE;

let counter = 0;
/** Short unique id for new junctions/roads. */
export function newId(prefix: string): string {
  counter += 1;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
}

// ---------------------------------------------------------------------------
// Exact number parsing
// ---------------------------------------------------------------------------

export type ParseResult = { ok: true; value: Fraction } | { ok: false; error: string };

const DECIMAL_RE = /^([+-]?)(\d+\.?\d*|\.\d+)(?:[eE]([+-]?\d+))?$/;
const FRACTION_RE = /^([+-]?\d+)\s*\/\s*(\d+)$/;

/**
 * Parse user text into an EXACT fraction. Accepts integers, decimals ("12.5"),
 * scientific notation ("1e9") and fractions ("1/3"). Never goes through
 * floating point, so "0.1" really is 1/10.
 */
export function parseQuantity(raw: string | undefined | null): ParseResult {
  const text = (raw ?? "").trim().replace(/,/g, "");
  if (text === "") return { ok: false, error: "Value is required" };
  const frac = FRACTION_RE.exec(text);
  if (frac) {
    if (BigInt(frac[2]) === 0n) return { ok: false, error: "Cannot divide by zero" };
    return { ok: true, value: new Fraction(BigInt(frac[1]), BigInt(frac[2])) };
  }
  const dec = DECIMAL_RE.exec(text);
  if (!dec) return { ok: false, error: `"${raw}" is not a number` };
  let value = new Fraction(dec[2].startsWith(".") ? "0" + dec[2] : dec[2].replace(/\.$/, ""));
  if (dec[3]) {
    const exp = parseInt(dec[3], 10);
    if (Math.abs(exp) > 30) return { ok: false, error: "Number is too large" };
    const pow = new Fraction(10n ** BigInt(Math.abs(exp)));
    value = exp >= 0 ? value.mul(pow) : value.div(pow);
  }
  if (dec[1] === "-") value = value.neg();
  return { ok: true, value };
}

/** Convert a stored JS number to an exact fraction via its decimal text. */
export function numberToFraction(n: number): Fraction {
  const r = parseQuantity(String(n));
  if (!r.ok) throw new Error(`Invalid number ${n}`);
  return r.value;
}

/** Text that represents a road's counted value (what the user typed, or the stored number). */
export function valueTextOf(r: Road): string {
  if (r.valueText !== undefined) return r.valueText;
  return r.value === undefined || Number.isNaN(r.value) ? "" : String(r.value);
}

export function capacityTextOf(r: Road): string {
  if (r.capacityText !== undefined) return r.capacityText;
  return r.capacity === undefined || Number.isNaN(r.capacity) ? "" : String(r.capacity);
}

/** Exact value of a known road, or null if it is missing/invalid. */
export function roadValue(r: Road): Fraction | null {
  const p = parseQuantity(valueTextOf(r));
  return p.ok ? p.value : null;
}

/** Exact capacity of a road, or null if none was given (or it is invalid). */
export function roadCapacity(r: Road): Fraction | null {
  const t = capacityTextOf(r);
  if (t.trim() === "") return null;
  const p = parseQuantity(t);
  return p.ok ? p.value : null;
}

// ---------------------------------------------------------------------------
// Naming helpers
// ---------------------------------------------------------------------------

export function junctionName(net: Network, id: string): string {
  if (id === OUTSIDE) return "Outside";
  const j = net.junctions.find((x) => x.id === id);
  if (!j) return "?";
  return j.name.trim() || "(unnamed)";
}

/** "A → B", "Outside → A" etc. */
export function roadRoute(net: Network, r: Road): string {
  return `${junctionName(net, r.from)} → ${junctionName(net, r.to)}`;
}

/**
 * Human-friendly name for a road. A label the user typed wins; otherwise the
 * name is generated from the road's CURRENT ends ("A→B", "In at A",
 * "Out at B"), so it always follows renames and re-routing.
 */
export function autoRoadName(net: Network, r: Road): string {
  if (r.from === OUTSIDE && r.to !== OUTSIDE) return `In at ${junctionName(net, r.to)}`;
  if (r.to === OUTSIDE && r.from !== OUTSIDE) return `Out at ${junctionName(net, r.from)}`;
  return `${junctionName(net, r.from)}→${junctionName(net, r.to)}`;
}

export function roadDisplayName(net: Network, r: Road): string {
  return r.label?.trim() ? r.label.trim() : autoRoadName(net, r);
}

/** Next free junction name: A, B, …, Z, AA, AB, … */
export function nextJunctionName(net: Network): string {
  const used = new Set(net.junctions.map((j) => j.name));
  for (let i = 0; i < 10000; i++) {
    let n = i;
    let s = "";
    do {
      s = String.fromCharCode(65 + (n % 26)) + s;
      n = Math.floor(n / 26) - 1;
    } while (n >= 0);
    if (!used.has(s)) return s;
  }
  return `J${net.junctions.length + 1}`;
}

// ---------------------------------------------------------------------------
// JSON import (defensive: never trust a file)
// ---------------------------------------------------------------------------

/**
 * Validate and normalise an imported JSON object. Throws an Error with a
 * friendly message when the shape is wrong, so the caller can show a toast and
 * keep the current work untouched.
 */
export function parseNetworkJson(data: unknown): Network {
  const fail = (msg: string): never => {
    throw new Error(msg);
  };
  if (typeof data !== "object" || data === null) fail("File does not contain a JSON object.");
  const obj = data as Record<string, unknown>;
  const root = (obj.network && typeof obj.network === "object" ? obj.network : obj) as Record<string, unknown>;
  if (!Array.isArray(root.junctions)) fail('Missing "junctions" array.');
  if (!Array.isArray(root.roads)) fail('Missing "roads" array.');
  const junctions: Junction[] = (root.junctions as unknown[]).map((j, i) => {
    const o = j as Record<string, unknown>;
    if (!o || typeof o !== "object") fail(`Junction #${i + 1} is not an object.`);
    if (typeof o.id !== "string" || !o.id) fail(`Junction #${i + 1} has no "id".`);
    if (o.id === OUTSIDE) fail(`Junction id "${OUTSIDE}" is reserved.`);
    return {
      id: o.id as string,
      name: typeof o.name === "string" && o.name ? (o.name as string) : (o.id as string),
      x: typeof o.x === "number" && Number.isFinite(o.x) ? (o.x as number) : i * 150,
      y: typeof o.y === "number" && Number.isFinite(o.y) ? (o.y as number) : 0,
    };
  });
  const ids = new Set<string>();
  for (const j of junctions) {
    if (ids.has(j.id)) fail(`Duplicate junction id "${j.id}".`);
    ids.add(j.id);
  }
  const roadIds = new Set<string>();
  const roads: Road[] = (root.roads as unknown[]).map((r, i) => {
    const o = r as Record<string, unknown>;
    if (!o || typeof o !== "object") fail(`Road #${i + 1} is not an object.`);
    if (typeof o.id !== "string" || !o.id) fail(`Road #${i + 1} has no "id".`);
    if (roadIds.has(o.id as string)) fail(`Duplicate road id "${o.id}".`);
    roadIds.add(o.id as string);
    for (const end of ["from", "to"] as const) {
      const v = o[end];
      if (typeof v !== "string") fail(`Road "${o.id}" has no "${end}".`);
      if (v !== OUTSIDE && !ids.has(v as string)) fail(`Road "${o.id}" points to unknown junction "${v}".`);
    }
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
    const str = (v: unknown) => (typeof v === "string" ? v : undefined);
    return {
      id: o.id as string,
      from: o.from as string,
      to: o.to as string,
      label: typeof o.label === "string" ? (o.label as string) : "",
      known: Boolean(o.known),
      value: num(o.value),
      capacity: num(o.capacity),
      valueText: str(o.valueText),
      capacityText: str(o.capacityText),
      stubDx: num(o.stubDx),
      stubDy: num(o.stubDy),
    };
  });
  return { name: typeof root.name === "string" ? (root.name as string) : "Imported network", junctions, roads };
}
