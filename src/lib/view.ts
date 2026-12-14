/**
 * view.ts — per-road display info derived from the analysis (labels, colours,
 * live values at the current slider position). Shared by canvas and tables.
 */
import Fraction from "fraction.js";
import { type Network, roadCapacity, roadValue } from "./network";
import { type Analysis } from "./analysis";
import { affineEval, affineIsConstant, affineText, fracText, varText } from "./format";
import { roadFieldErrors } from "./validate";

export interface RoadView {
  varName?: string; // "x3" for unknown roads
  exprText?: string; // "400 + t" (unknown roads, once solved)
  value?: Fraction; // flow at the current parameter values
  negative: boolean;
  overCapacity: boolean;
  invalid: boolean; // has a field error
  solved: boolean;
}

export function roadViews(net: Network, an: Analysis, sample: Fraction[]): Record<string, RoadView> {
  const out: Record<string, RoadView> = {};
  for (const r of net.roads) {
    const idx = an.system.varOfRoad.get(r.id);
    const errs = roadFieldErrors(net, r);
    const invalid = Object.keys(errs).length > 0;
    const a = an.flows[r.id];
    const value = r.known ? (roadValue(r) ?? undefined) : a ? affineEval(a, sample) : undefined;
    const cap = roadCapacity(r);
    out[r.id] = {
      varName: idx === undefined ? undefined : varText(idx),
      exprText: !r.known && a ? (affineIsConstant(a) ? fracText(a.c) : affineText(a, an.params)) : undefined,
      value,
      negative: !!value && value.s < 0n,
      overCapacity: !!value && !!cap && value.compare(cap) > 0,
      invalid,
      solved: !r.known && !!a,
    };
  }
  return out;
}
