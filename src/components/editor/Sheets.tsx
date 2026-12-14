/**
 * Inspector panels for editing one road or one junction.
 *
 * They are docked INSIDE the editor card (not over the page), so the
 * equations and results columns stay visible and you can watch them update
 * as you type. Esc or the × button closes them.
 */
import { useEffect, useId, type ReactNode } from "react";
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Trash2, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { OUTSIDE, type Network, type Road, autoRoadName, capacityTextOf, roadDisplayName, roadRoute, valueTextOf } from "@/lib/network";
import { roadFieldErrors } from "@/lib/validate";
import { type RoadView } from "@/lib/view";
import { fracDecimal, fracText } from "@/lib/format";
import { type NetworkApi } from "@/state/useNetwork";
import { knownPatch, quantityPatch } from "./patches";

function Panel({ title, subtitle, onClose, children }: { title: string; subtitle?: ReactNode; onClose: () => void; children: ReactNode }) {
  const uid = useId();
  // Esc closes the panel (unless a select/text field wants the key).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <aside
      role="dialog"
      aria-labelledby={`${uid}-t`}
      className="absolute inset-y-2 right-2 z-20 flex w-[min(320px,calc(100%-1rem))] flex-col gap-3 overflow-y-auto rounded-lg border border-slate-200 bg-white p-4 shadow-2xl"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id={`${uid}-t`} className="truncate text-base font-semibold text-slate-900">
            {title}
          </h2>
          {subtitle && <div className="text-sm text-slate-600">{subtitle}</div>}
        </div>
        <button className="rounded p-1 text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" onClick={onClose} aria-label="Close panel">
          <X className="size-4" />
        </button>
      </div>
      {children}
    </aside>
  );
}

export function RoadSheet({ network, road, view, api, onClose }: { network: Network; road: Road | null; view?: RoadView; api: NetworkApi; onClose: () => void }) {
  const uid = useId();
  if (!road) return null;
  const errs = roadFieldErrors(network, road);
  const ext = road.from === OUTSIDE || road.to === OUTSIDE;
  const options = (outside: string) => (
    <>
      <option value={OUTSIDE}>{outside}</option>
      {network.junctions.map((j) => (
        <option key={j.id} value={j.id}>
          {j.name || "(unnamed)"}
        </option>
      ))}
    </>
  );
  return (
    <Panel
      title={`Road ${roadDisplayName(network, road)}`}
      subtitle={
        <span className="flex flex-wrap items-center gap-1.5">
          {roadRoute(network, road)}
          {ext && <Badge variant={road.from === OUTSIDE ? "green" : "default"}>{road.from === OUTSIDE ? "entry" : "exit"}</Badge>}
          {view?.varName && <Badge variant="blue">{view.varName}</Badge>}
        </span>
      }
      onClose={onClose}
    >
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor={`${uid}-from`}>From</Label>
          <NativeSelect id={`${uid}-from`} value={road.from} invalid={!!errs.route} onChange={(e) => api.updateRoad(road.id, { from: e.target.value })}>
            {options("Outside (entry)")}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${uid}-to`}>To</Label>
          <NativeSelect id={`${uid}-to`} value={road.to} invalid={!!errs.route} onChange={(e) => api.updateRoad(road.id, { to: e.target.value })}>
            {options("Outside (exit)")}
          </NativeSelect>
        </div>
        {errs.route && <p className="col-span-2 text-sm text-red-600">{errs.route}</p>}
        <Button variant="outline" size="sm" className="col-span-2" onClick={() => api.updateRoad(road.id, { from: road.to, to: road.from })}>
          <ArrowLeftRight /> Reverse direction
        </Button>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-md border border-slate-200 p-3">
        <div>
          <Label htmlFor={`${uid}-known`} className="text-[15px]">
            {road.known ? "Known (counted)" : "Unknown (solve for it)"}
          </Label>
          <p className="text-xs text-slate-500">{road.known ? "We have a traffic count for this road." : `The solver works out ${view?.varName ?? "its flow"}.`}</p>
        </div>
        <Switch id={`${uid}-known`} checked={road.known} onCheckedChange={(known) => api.updateRoad(road.id, knownPatch(road, known, view))} aria-label="Known road" />
      </div>

      {road.known && (
        <div className="space-y-1">
          <Label htmlFor={`${uid}-value`}>Vehicles per hour</Label>
          <Input
            id={`${uid}-value`}
            inputMode="decimal"
            autoFocus={valueTextOf(road) === ""}
            value={valueTextOf(road)}
            invalid={!!errs.value}
            aria-describedby={errs.value ? `${uid}-value-err` : undefined}
            placeholder="e.g. 400, 12.5 or 1/3"
            onChange={(e) => api.updateRoad(road.id, quantityPatch("value", e.target.value))}
          />
          {errs.value && (
            <p id={`${uid}-value-err`} className="text-sm text-red-600">
              {errs.value}
            </p>
          )}
        </div>
      )}

      {!road.known && view?.solved && (
        <div className={`rounded-md border p-3 text-sm ${view.negative ? "border-red-300 bg-red-50" : "border-blue-200 bg-blue-50"}`}>
          <div className="font-semibold">
            {view.varName} = {view.exprText}
          </div>
          {view.value && (
            <div className="text-slate-600">
              Current value: {fracText(view.value)} {view.value.d !== 1n && `≈ ${fracDecimal(view.value)}`}
            </div>
          )}
        </div>
      )}

      <div className="space-y-1">
        <Label htmlFor={`${uid}-cap`}>Capacity (optional)</Label>
        <Input id={`${uid}-cap`} inputMode="decimal" value={capacityTextOf(road)} invalid={!!errs.capacity} placeholder="max vehicles per hour" onChange={(e) => api.updateRoad(road.id, quantityPatch("capacity", e.target.value))} />
        {errs.capacity && <p className="text-sm text-red-600">{errs.capacity}</p>}
        {!errs.capacity && view?.overCapacity && <p className="text-sm text-amber-700">Flow exceeds this capacity.</p>}
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${uid}-label`}>Custom name (optional)</Label>
        <Input id={`${uid}-label`} value={road.label} placeholder={autoRoadName(network, road)} onChange={(e) => api.updateRoad(road.id, { label: e.target.value })} />
        <p className="text-xs text-slate-500">Leave blank to name it automatically from its ends.</p>
      </div>

      <Button
        variant="outline"
        className="mt-auto border-red-200 text-red-700 hover:bg-red-50"
        onClick={() => {
          api.deleteRoads([road.id]);
          onClose();
        }}
      >
        <Trash2 /> Delete road
      </Button>
    </Panel>
  );
}

export function JunctionSheet({
  network,
  junctionId,
  api,
  onClose,
  onOpenRoad,
}: {
  network: Network;
  junctionId: string | null;
  api: NetworkApi;
  onClose: () => void;
  onOpenRoad: (id: string) => void;
}) {
  const uid = useId();
  const j = network.junctions.find((x) => x.id === junctionId);
  if (!j) return null;
  const roads = network.roads.filter((r) => r.from === j.id || r.to === j.id);
  const dupName = network.junctions.some((o) => o.id !== j.id && o.name.trim() && o.name.trim() === j.name.trim());
  const addExternal = (kind: "in" | "out") => {
    // New entry/exit roads start as UNKNOWN so the network stays solvable;
    // flip the switch to enter a count.
    const id = api.addRoad({ from: kind === "in" ? OUTSIDE : j.id, to: kind === "in" ? j.id : OUTSIDE, label: "", known: false });
    onOpenRoad(id);
  };
  return (
    <Panel title={`Junction ${j.name || "(unnamed)"}`} subtitle="Traffic in must equal traffic out here." onClose={onClose}>
      <div className="space-y-1">
        <Label htmlFor={`${uid}-name`}>Name</Label>
        <Input id={`${uid}-name`} value={j.name} invalid={!j.name.trim()} onChange={(e) => api.updateJunction(j.id, { name: e.target.value })} />
        {!j.name.trim() && <p className="text-sm text-red-600">Give the junction a name.</p>}
        {dupName && <p className="text-sm text-amber-700">Another junction has the same name.</p>}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" size="sm" onClick={() => addExternal("in")}>
          <ArrowDownToLine className="text-emerald-600" /> Entry road
        </Button>
        <Button variant="outline" size="sm" onClick={() => addExternal("out")}>
          <ArrowUpFromLine className="text-violet-600" /> Exit road
        </Button>
      </div>
      <div>
        <h3 className="mb-1.5 text-sm font-semibold text-slate-700">Roads at {j.name || "this junction"}</h3>
        {roads.length === 0 ? (
          <p className="text-sm text-amber-700">No roads yet — this junction is left out of the equations. Drag its blue dot to another junction, or add an entry/exit road.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {roads.map((r) => (
              <li key={r.id}>
                <button className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => onOpenRoad(r.id)}>
                  <span>
                    <span className="font-medium">{r.from === r.to ? "loop" : r.to === j.id ? "in" : "out"}</span> · {roadDisplayName(network, r)}
                  </span>
                  <span className={r.known ? "font-mono text-slate-700" : "font-mono text-blue-700"}>{r.known ? valueTextOf(r) || "?" : "unknown"}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-xs text-slate-500">Moving a junction only changes the drawing. The maths depends on which roads connect which junctions, not on where they sit.</p>
      <Button
        variant="outline"
        className="mt-auto border-red-200 text-red-700 hover:bg-red-50"
        onClick={() => {
          api.deleteJunctions([j.id]);
          onClose();
        }}
      >
        <Trash2 /> Delete junction and its roads
      </Button>
    </Panel>
  );
}
