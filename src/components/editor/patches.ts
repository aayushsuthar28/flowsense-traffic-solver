/**
 * patches.ts — small helpers that turn an edit in a road field into the
 * change to store on the road. Shared by the road panel and the table.
 */
import { type Road, parseQuantity, valueTextOf } from "@/lib/network";
import { type RoadView } from "@/lib/view";
import { fracText } from "@/lib/format";

/** Patch for a value/capacity text field: keep the text, and a number when valid. */
export function quantityPatch(field: "value" | "capacity", text: string): Partial<Road> {
  const p = parseQuantity(text);
  const num = p.ok ? p.value.valueOf() : undefined;
  return field === "value" ? { valueText: text, value: num } : { capacityText: text, capacity: text.trim() === "" ? undefined : num };
}

/** Patch for switching a road between Known and Unknown. */
export function knownPatch(road: Road, known: boolean, view?: RoadView): Partial<Road> {
  if (!known) return { known };
  // Turning a solved road into a counted one: start from its current solved
  // value (if it is a sensible count) so the network stays solvable.
  if (valueTextOf(road).trim() === "" && view?.value && view.value.s >= 0n) {
    const text = fracText(view.value);
    return { known, valueText: text, value: view.value.valueOf() };
  }
  return { known };
}
