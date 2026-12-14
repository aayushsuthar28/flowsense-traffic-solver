/**
 * TableEditor — fast keyboard entry of a network as rows, and a fallback to
 * the drawing canvas. Every field validates inline.
 */
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { OUTSIDE, type Network, autoRoadName, capacityTextOf, valueTextOf } from "@/lib/network";
import { roadFieldErrors } from "@/lib/validate";
import { type RoadView } from "@/lib/view";
import { type NetworkApi } from "@/state/useNetwork";
import { knownPatch, quantityPatch } from "./patches";
import { cn } from "@/lib/utils";

export function TableEditor({ network, views, api }: { network: Network; views: Record<string, RoadView>; api: NetworkApi }) {
  const junctionOptions = (outsideLabel: string) => (
    <>
      <option value={OUTSIDE}>{outsideLabel}</option>
      {network.junctions.map((j) => (
        <option key={j.id} value={j.id}>
          {j.name}
        </option>
      ))}
    </>
  );

  return (
    <div className="flex h-full flex-col gap-4 overflow-auto p-3">
      <section aria-labelledby="tbl-junctions">
        <div className="mb-2 flex items-center justify-between">
          <h3 id="tbl-junctions" className="text-sm font-semibold text-slate-700">
            Junctions ({network.junctions.length})
          </h3>
          <Button size="sm" variant="outline" onClick={() => api.addJunction()}>
            <Plus /> Junction
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          {network.junctions.length === 0 && <p className="text-sm text-slate-500">No junctions yet.</p>}
          {network.junctions.map((j) => (
            <div key={j.id} className="flex items-center gap-1 rounded-md border border-slate-200 bg-white p-1">
              <Input
                aria-label={`Name of junction ${j.name}`}
                className="h-8 w-20"
                value={j.name}
                invalid={!j.name.trim()}
                onChange={(e) => api.updateJunction(j.id, { name: e.target.value })}
              />
              <Button size="icon" variant="ghost" aria-label={`Delete junction ${j.name}`} onClick={() => api.deleteJunctions([j.id])}>
                <Trash2 className="text-slate-500" />
              </Button>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="tbl-roads" className="min-h-0">
        <div className="mb-2 flex items-center justify-between">
          <h3 id="tbl-roads" className="text-sm font-semibold text-slate-700">
            Roads ({network.roads.length})
          </h3>
          <Button
            size="sm"
            variant="outline"
            disabled={network.junctions.length === 0}
            onClick={() => api.addRoad({ from: OUTSIDE, to: network.junctions[0].id, label: "", known: false })}
          >
            <Plus /> Road
          </Button>
        </div>
        <div className="overflow-x-auto rounded-md border border-slate-200">
          <table className="w-full min-w-[580px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-2 py-2">Var</th>
                <th className="px-2 py-2">Name</th>
                <th className="px-2 py-2">From</th>
                <th className="px-2 py-2">To</th>
                <th className="px-2 py-2">Known?</th>
                <th className="px-2 py-2">Value</th>
                <th className="px-2 py-2">Capacity</th>
                <th className="px-2 py-2">
                  <span className="sr-only">Delete</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {network.roads.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-6 text-center text-slate-500">
                    No roads yet. Add a junction, then a road.
                  </td>
                </tr>
              )}
              {network.roads.map((r) => {
                const errs = roadFieldErrors(network, r);
                const v = views[r.id];
                return (
                  <tr key={r.id} className="border-t border-slate-100 align-top">
                    <td className="px-2 py-1.5 pt-3.5 font-mono text-xs font-semibold text-blue-700">{v?.varName ?? "—"}</td>
                    <td className="px-2 py-1.5">
                      <Input aria-label="Road name" className="h-8 w-24" value={r.label} placeholder={autoRoadName(network, r)} onChange={(e) => api.updateRoad(r.id, { label: e.target.value })} />
                    </td>
                    <td className="px-2 py-1.5">
                      <NativeSelect aria-label="From" className="h-8 w-24" value={r.from} invalid={!!errs.route} onChange={(e) => api.updateRoad(r.id, { from: e.target.value })}>
                        {junctionOptions("Outside")}
                      </NativeSelect>
                      {errs.route && <p className="mt-1 w-56 text-xs text-red-600">{errs.route}</p>}
                    </td>
                    <td className="px-2 py-1.5">
                      <NativeSelect aria-label="To" className="h-8 w-24" value={r.to} invalid={!!errs.route} onChange={(e) => api.updateRoad(r.id, { to: e.target.value })}>
                        {junctionOptions("Outside")}
                      </NativeSelect>
                    </td>
                    <td className="px-2 py-1.5 pt-3">
                      <Switch aria-label="Known road" checked={r.known} onCheckedChange={(known) => api.updateRoad(r.id, knownPatch(r, known, v))} />
                    </td>
                    <td className="px-2 py-1.5">
                      {r.known ? (
                        <>
                          <Input aria-label="Value" inputMode="decimal" className="h-8 w-20" value={valueTextOf(r)} invalid={!!errs.value} onChange={(e) => api.updateRoad(r.id, quantityPatch("value", e.target.value))} />
                          {errs.value && <p className="mt-1 w-32 text-xs text-red-600">{errs.value}</p>}
                        </>
                      ) : (
                        <span className={cn("block pt-1.5 font-mono text-xs", v?.negative ? "text-red-600" : "text-blue-700")}>{v?.exprText ?? "unknown"}</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      <Input aria-label="Capacity" inputMode="decimal" className="h-8 w-20" placeholder="—" value={capacityTextOf(r)} invalid={!!errs.capacity} onChange={(e) => api.updateRoad(r.id, quantityPatch("capacity", e.target.value))} />
                      {errs.capacity && <p className="mt-1 w-32 text-xs text-red-600">{errs.capacity}</p>}
                    </td>
                    <td className="px-2 py-1.5">
                      <Button size="icon" variant="ghost" aria-label="Delete road" onClick={() => api.deleteRoads([r.id])}>
                        <Trash2 className="text-slate-500" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
