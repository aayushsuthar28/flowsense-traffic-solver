/**
 * useNetwork — the single source of truth for the road network, with small
 * immutable update helpers used by the canvas, the table and the side sheets.
 */
import { useCallback, useState } from "react";
import { stubPositions } from "@/lib/layout";
import { OUTSIDE, type Junction, type Network, type Road, newId, nextJunctionName } from "@/lib/network";

export function useNetwork(initial: () => Network) {
  const [network, setNetwork] = useState<Network>(initial);

  const addJunction = useCallback((pos?: { x: number; y: number }): string => {
    const id = newId("j");
    setNetwork((n) => ({
      ...n,
      junctions: [...n.junctions, { id, name: nextJunctionName(n), x: pos?.x ?? 80 + n.junctions.length * 40, y: pos?.y ?? 80 + n.junctions.length * 30 }],
    }));
    return id;
  }, []);

  const updateJunction = useCallback((id: string, patch: Partial<Junction>) => {
    setNetwork((n) => ({ ...n, junctions: n.junctions.map((j) => (j.id === id ? { ...j, ...patch } : j)) }));
  }, []);

  /** Delete junctions and every road attached to them. */
  const deleteJunctions = useCallback((ids: string[]) => {
    const set = new Set(ids);
    setNetwork((n) => ({
      ...n,
      junctions: n.junctions.filter((j) => !set.has(j.id)),
      roads: n.roads.filter((r) => !set.has(r.from) && !set.has(r.to)),
    }));
  }, []);

  const addRoad = useCallback((road: Omit<Road, "id">): string => {
    const id = newId("r");
    setNetwork((n) => ({ ...n, roads: [...n.roads, { ...road, id }] }));
    return id;
  }, []);

  const updateRoad = useCallback((id: string, patch: Partial<Road>) => {
    setNetwork((n) => ({
      ...n,
      roads: n.roads.map((r) => {
        if (r.id !== id) return r;
        const next = { ...r, ...patch };
        // Re-routed road: forget its old stub placement so it is re-placed next to the new junction.
        if (next.from !== r.from || next.to !== r.to) {
          delete next.stubDx;
          delete next.stubDy;
        }
        return next;
      }),
    }));
  }, []);

  const deleteRoads = useCallback((ids: string[]) => {
    const set = new Set(ids);
    setNetwork((n) => ({ ...n, roads: n.roads.filter((r) => !set.has(r.id)) }));
  }, []);

  /**
   * Persist canvas positions after a drag. Junctions store absolute positions;
   * external-road stubs store an offset from their junction so they follow it.
   */
  const moveNodes = useCallback((moves: { id: string; x: number; y: number }[]) => {
    const pos = new Map(moves.map((m) => [m.id, m]));
    setNetwork((n) => {
      const auto = stubPositions(n); // where auto-placed stubs are drawn right now
      const junctions = n.junctions.map((j) => (pos.has(j.id) ? { ...j, x: pos.get(j.id)!.x, y: pos.get(j.id)!.y } : j));
      const roads = n.roads.map((r) => {
        if (r.from !== OUTSIDE && r.to !== OUTSIDE) return r;
        const jid = r.from === OUTSIDE ? r.to : r.from;
        const p = pos.get(`stub-${r.id}`);
        if (p) {
          // The stub itself was dragged: remember it relative to its junction.
          const j = junctions.find((x) => x.id === jid);
          return j ? { ...r, stubDx: p.x - j.x, stubDy: p.y - j.y } : r;
        }
        // Its junction moved and the stub was auto-placed: pin it where it is
        // drawn now, relative to the junction, so it travels with it.
        if (pos.has(jid) && r.stubDx === undefined && auto.has(r.id)) {
          const old = n.junctions.find((x) => x.id === jid)!;
          const a = auto.get(r.id)!;
          return { ...r, stubDx: a.x - old.x, stubDy: a.y - old.y };
        }
        return r;
      });
      return { ...n, junctions, roads };
    });
  }, []);

  return { network, setNetwork, addJunction, updateJunction, deleteJunctions, addRoad, updateRoad, deleteRoads, moveNodes };
}

export type NetworkApi = ReturnType<typeof useNetwork>;
