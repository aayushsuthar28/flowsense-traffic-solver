/**
 * layout.ts — where the small In/Out stubs of external roads are drawn.
 * Pure drawing helpers: nothing here affects the maths.
 */
import { OUTSIDE, type Network } from "./network";

export const JUNCTION_SIZE = 64;
export const STUB_W = 64;
export const STUB_H = 28;

/** Auto-place an external road's stub away from the network centre. */
export function stubPositions(net: Network): Map<string, { x: number; y: number }> {
  const out = new Map<string, { x: number; y: number }>();
  if (!net.junctions.length) return out;
  const cx = net.junctions.reduce((s, j) => s + j.x, 0) / net.junctions.length;
  const cy = net.junctions.reduce((s, j) => s + j.y, 0) / net.junctions.length;
  for (const j of net.junctions) {
    const ext = net.roads.filter((r) => (r.from === OUTSIDE && r.to === j.id) || (r.to === OUTSIDE && r.from === j.id));
    let base = Math.atan2(j.y - cy, j.x - cx);
    if (Math.hypot(j.x - cx, j.y - cy) < 1) base = Math.PI;
    ext.forEach((r, i) => {
      const ang = base + (i - (ext.length - 1) / 2) * 0.75;
      const jx = j.x + JUNCTION_SIZE / 2;
      const jy = j.y + JUNCTION_SIZE / 2;
      out.set(r.id, { x: jx + Math.cos(ang) * 125 - STUB_W / 2, y: jy + Math.sin(ang) * 125 - STUB_H / 2 });
    });
  }
  return out;
}

