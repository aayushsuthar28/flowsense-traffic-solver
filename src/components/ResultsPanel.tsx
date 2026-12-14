/**
 * ResultsPanel — the right column: classification badge, solved flows,
 * free-parameter controls, physical reality check, verification and insights.
 */
import type { ReactNode } from "react";
import Fraction from "fraction.js";
import { AlertTriangle, CheckCircle2, CircleAlert, CircleCheck, CircleX, Info, Lightbulb, Split, XCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { Tex } from "./Tex";
import { type Analysis, type PhysicalWarning, type Status, type VerificationRow } from "@/lib/analysis";
import { type Network, numberToFraction, roadCapacity, roadDisplayName, roadRoute } from "@/lib/network";
import { type RoadView } from "@/lib/view";
import { affineEval, affineIsConstant, affineLatex, affineText, fracDecimal, fracText, paramLatex, varLatex } from "@/lib/format";
import { cn } from "@/lib/utils";

const STATUS_UI: Record<Status, { label: (k: number) => string; cls: string; icon: ReactNode }> = {
  unique: { label: () => "UNIQUE SOLUTION", cls: "bg-emerald-600 text-white", icon: <CheckCircle2 className="size-6" /> },
  determined: { label: () => "FULLY DETERMINED", cls: "bg-emerald-600 text-white", icon: <CheckCircle2 className="size-6" /> },
  infinite: { label: (k) => `INFINITELY MANY SOLUTIONS (${k} free variable${k > 1 ? "s" : ""})`, cls: "bg-amber-500 text-white", icon: <Split className="size-6" /> },
  none: { label: () => "NO SOLUTION", cls: "bg-red-600 text-white", icon: <XCircle className="size-6" /> },
  invalid: { label: () => "CAN'T SOLVE YET", cls: "bg-slate-500 text-white", icon: <CircleAlert className="size-6" /> },
  empty: { label: () => "NOTHING TO SOLVE", cls: "bg-slate-400 text-white", icon: <Info className="size-6" /> },
};

const signed = (f: Fraction) => fracText(f).replace(/^-/, "−");

/** Exact value plus decimal when it isn't a whole number. */
function Exact({ value }: { value: Fraction }) {
  return (
    <span className="whitespace-nowrap">
      <span className="font-mono font-semibold">{signed(value)}</span>
      {value.d !== 1n && <span className="ml-1 text-xs text-slate-500">≈ {fracDecimal(value)}</span>}
    </span>
  );
}

interface Props {
  network: Network;
  analysis: Analysis;
  views: Record<string, RoadView>;
  sample: Fraction[];
  setSample: (s: Fraction[]) => void;
  sliderRange: { min: number; max: number; step: number }[];
  verification: VerificationRow[];
  physical: PhysicalWarning[];
  onSelectRoad: (id: string) => void;
  /** Increments every time the network is re-solved (drives the highlight). */
  version: number;
}

export function ResultsPanel({ network, analysis: an, views, sample, setSample, sliderRange, verification, physical, onSelectRoad, version }: Props) {
  const ui = STATUS_UI[an.status];
  const k = an.params.length;
  const errors = an.issues.filter((i) => i.level === "error");
  const notes = an.issues.filter((i) => i.level !== "error");
  const solvedRoads = network.roads.filter((r) => an.flows[r.id]);
  const unknownRoads = solvedRoads.filter((r) => !r.known);
  const atSample = k ? ` at ${an.params.map((p, i) => `${p} = ${signed(sample[i] ?? new Fraction(0))}`).join(", ")}` : "";
  const negatives = physical.filter((p) => p.kind === "negative");

  return (
    <div className="flex flex-col gap-3">
      {/* ------------------------------------------------------------ status */}
      <Card key={version} className={cn("overflow-hidden", version > 1 && "fs-flash")} aria-live="polite">
        <div className={cn("flex items-center gap-2 px-4 py-3 text-lg font-bold tracking-wide", ui.cls)}>
          {ui.icon}
          <span>{ui.label(k)}</span>
        </div>
        <CardContent className="space-y-2 pt-3">
          <p className="text-[15px] text-slate-800">{an.headline}</p>
          {version > 1 && <p className="text-xs text-slate-500">Re-solved automatically after your last change ({an.system.equations.length} equations, {an.system.variables.length} unknowns).</p>}
          {an.rankExplanation && (
            <p className="rounded bg-slate-50 px-2 py-1.5 font-mono text-xs text-slate-600">
              <span className="font-sans font-semibold text-slate-700">Rank test: </span>
              {an.rankExplanation}
            </p>
          )}
          {an.inconsistency && (
            <div className="space-y-1.5 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">
              <div>
                After elimination, row R{an.inconsistency.row + 1} reads <Tex math={`0 = ${fracText(an.inconsistency.value)}`} /> — impossible.
              </div>
              {an.inconsistency.explanations.map((e, i) => (
                <p key={i} className="font-medium">
                  {e}
                </p>
              ))}
            </div>
          )}
          {an.status === "invalid" && (
            <ul className="space-y-1">
              {errors.map((e, i) => (
                <li key={i}>
                  <button className="flex w-full items-start gap-1.5 rounded px-1 text-left text-sm text-red-700 hover:bg-red-50" onClick={() => e.roadId && onSelectRoad(e.roadId)}>
                    <CircleX className="mt-0.5 size-4 shrink-0" /> {e.message}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* ------------------------------------------------------------ results table */}
      {solvedRoads.length > 0 && an.status !== "none" && (
        <Card>
          <CardHeader>
            <CardTitle>Road flows</CardTitle>
            <span className="text-xs text-slate-500">vehicles / hour{atSample}</span>
          </CardHeader>
          <CardContent className="overflow-x-auto px-0">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-1.5">Road</th>
                  <th className="px-2 py-1.5">From → To</th>
                  <th className="px-2 py-1.5">Flow</th>
                  <th className="px-3 py-1.5">Status</th>
                </tr>
              </thead>
              <tbody>
                {solvedRoads.map((r) => {
                  const a = an.flows[r.id];
                  const v = views[r.id];
                  const value = affineEval(a, sample);
                  const cap = roadCapacity(r);
                  return (
                    <tr key={r.id} className={cn("border-t border-slate-100", v?.negative && "bg-red-50")}>
                      <td className="px-3 py-1.5">
                        <button className="text-left hover:underline" onClick={() => onSelectRoad(r.id)}>
                          {v?.varName && <span className="mr-1 font-mono text-xs font-bold text-blue-700">{v.varName}</span>}
                          {roadDisplayName(network, r)}
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-slate-600">{roadRoute(network, r)}</td>
                      <td className="px-2 py-1.5">
                        {affineIsConstant(a) ? (
                          <Exact value={value} />
                        ) : (
                          <div>
                            <Tex math={affineLatex(a, an.params.map(paramLatex))} />
                            <div className="text-xs text-slate-500">
                              = <Exact value={value} />
                            </div>
                          </div>
                        )}
                        {cap && <div className={cn("text-xs", v?.overCapacity ? "font-semibold text-red-600" : "text-slate-400")}>cap {fracText(cap)}</div>}
                      </td>
                      <td className="px-3 py-1.5">
                        <RoadStatus known={r.known} constant={affineIsConstant(a)} negative={!!v?.negative} over={!!v?.overCapacity} free={an.freeVars.includes(an.system.varOfRoad.get(r.id) ?? -1)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* ------------------------------------------------------------ parameters */}
      {an.status === "infinite" && (
        <Card className="border-amber-300">
          <CardHeader>
            <CardTitle>Free variables</CardTitle>
            <Badge variant="amber">{k} parameter{k > 1 ? "s" : ""}</Badge>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-slate-600">
              {an.freeVars.map((v, i) => (
                <span key={v} className="mr-2">
                  <Tex math={`${varLatex(v)} = ${paramLatex(an.params[i])}`} />
                </span>
              ))}
              — choose {k > 1 ? "these" : "this"} freely; every other road follows.
            </p>
            {an.feasibility && (
              <div className={cn("rounded-md border p-3 text-sm", an.feasibility.feasible ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50")}>
                {an.feasibility.feasible ? (
                  <>
                    <div className="text-[15px] font-semibold text-emerald-900">
                      Physically valid for{" "}
                      <Tex
                        math={
                          an.feasibility.lo && an.feasibility.hi
                            ? `${fracText(an.feasibility.lo)} \\le ${an.params[0]} \\le ${fracText(an.feasibility.hi)}`
                            : an.feasibility.lo
                              ? `${an.params[0]} \\ge ${fracText(an.feasibility.lo)}`
                              : an.feasibility.hi
                                ? `${an.params[0]} \\le ${fracText(an.feasibility.hi)}`
                                : `\\text{any } ${an.params[0]}`
                        }
                      />
                    </div>
                    <div className="text-xs text-slate-600">
                      {an.feasibility.loReason && <>Lower bound from {an.feasibility.loReason}. </>}
                      {an.feasibility.hiReason && <>Upper bound from {an.feasibility.hiReason}. </>}
                      {!an.feasibility.hi && <>No upper limit: extra cars could circulate round the loop.</>}
                    </div>
                  </>
                ) : (
                  <div className="font-semibold text-red-800">No value of {an.params[0]} keeps every road non-negative{network.roads.some((r) => roadCapacity(r)) ? " and within capacity" : ""} — this network can't carry these counts.</div>
                )}
              </div>
            )}
            {an.params.map((p, i) => {
              const rg = sliderRange[i];
              if (!rg) return null;
              const cur = sample[i] ?? new Fraction(0);
              return (
                <div key={p} className="space-y-1">
                  <div className="flex items-center justify-between text-sm">
                    <label className="font-semibold" htmlFor={`slider-${p}`}>
                      <Tex math={paramLatex(p)} /> = <span className="font-mono">{signed(cur)}</span>
                    </label>
                    <span className="text-xs text-slate-500">
                      {rg.min} … {rg.max}
                    </span>
                  </div>
                  <Slider
                    id={`slider-${p}`}
                    aria-label={`Parameter ${p}`}
                    min={rg.min}
                    max={rg.max}
                    step={rg.step}
                    value={[Math.min(rg.max, Math.max(rg.min, cur.valueOf()))]}
                    onValueChange={([v]) => {
                      const next = sample.slice();
                      next[i] = numberToFraction(Number(v.toFixed(6)));
                      setSample(next);
                    }}
                  />
                </div>
              );
            })}
            {k > 1 && (
              <p className={cn("text-sm font-medium", negatives.length ? "text-red-700" : "text-emerald-700")}>
                {negatives.length ? `${negatives.length} road${negatives.length > 1 ? "s go" : " goes"} negative${atSample} (red on the map).` : `All roads non-negative${atSample} ✓`}
              </p>
            )}
            {an.feasibility?.feasible && (
              <details className="text-sm">
                <summary className="cursor-pointer font-medium text-slate-700">Min / max flow on each road</summary>
                <table className="mt-1 w-full text-xs">
                  <thead className="text-left text-slate-500">
                    <tr>
                      <th className="py-1">Road</th>
                      <th>Expression</th>
                      <th>Min</th>
                      <th>Max</th>
                    </tr>
                  </thead>
                  <tbody>
                    {an.feasibility.ranges
                      .filter((rg) => unknownRoads.some((r) => r.id === rg.roadId))
                      .map((rg) => {
                        const r = network.roads.find((x) => x.id === rg.roadId)!;
                        return (
                          <tr key={rg.roadId} className="border-t border-slate-100">
                            <td className="py-1">{roadDisplayName(network, r)}</td>
                            <td className="font-mono">{affineText(an.flows[r.id], an.params)}</td>
                            <td className="font-mono">{rg.min ? signed(rg.min) : "−∞"}</td>
                            <td className="font-mono">{rg.max ? signed(rg.max) : "∞"}</td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </details>
            )}
          </CardContent>
        </Card>
      )}

      {/* ------------------------------------------------------------ physical check */}
      {(an.status === "unique" || an.status === "infinite") && (
        <Card className={physical.length ? "border-red-300" : ""}>
          <CardHeader>
            <CardTitle>Physical reality check</CardTitle>
            {physical.length ? <Badge variant="red">{physical.length} warning{physical.length > 1 ? "s" : ""}</Badge> : <Badge variant="green">OK</Badge>}
          </CardHeader>
          <CardContent>
            {physical.length === 0 ? (
              <p className="flex items-center gap-1.5 text-sm text-emerald-700">
                <CircleCheck className="size-4" /> Every road flows forwards{network.roads.some((r) => roadCapacity(r)) ? " and within capacity" : ""}{atSample}.
              </p>
            ) : (
              <ul className="space-y-2">
                {physical.map((w, i) => (
                  <li key={i} className="flex gap-2 text-sm text-red-800">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-600" />
                    <button className="text-left hover:underline" onClick={() => onSelectRoad(w.roadId)}>
                      {w.message}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {/* ------------------------------------------------------------ verification */}
      {verification.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Verification</CardTitle>
            {verification.every((v) => v.symbolicOk && v.sampleOk) ? <Badge variant="green">all balanced</Badge> : <Badge variant="red">unbalanced</Badge>}
          </CardHeader>
          <CardContent className="overflow-x-auto px-0">
            <p className="px-4 pb-2 text-xs text-slate-500">
              Solution substituted back into every original junction equation
              {k > 0 ? `: symbolically (the ${an.params.join(", ")} terms must cancel exactly) and numerically${atSample}.` : "."}
            </p>
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-1.5">Junction</th>
                  <th className="px-2 py-1.5">Inflow</th>
                  <th className="px-2 py-1.5">Outflow</th>
                  <th className="px-3 py-1.5">Balanced</th>
                </tr>
              </thead>
              <tbody>
                {verification.map((v) => {
                  const ok = v.symbolicOk && v.sampleOk;
                  return (
                    <tr key={v.junctionId} className={cn("border-t border-slate-100", !ok && "bg-red-50")}>
                      <td className="px-3 py-1.5 font-bold">{v.junction}</td>
                      {[v.inflow, v.outflow].map((a, idx) => (
                        <td key={idx} className="px-2 py-1.5">
                          {affineIsConstant(a) ? (
                            <Exact value={a.c} />
                          ) : (
                            <>
                              <Tex math={affineLatex(a, an.params.map(paramLatex))} />
                              <div className="text-xs text-slate-500">
                                = <Exact value={idx === 0 ? v.inSample : v.outSample} />
                              </div>
                            </>
                          )}
                        </td>
                      ))}
                      <td className="px-3 py-1.5 text-lg" aria-label={ok ? "balanced" : "not balanced"}>
                        {ok ? "✅" : "❌"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {/* ------------------------------------------------------------ insights */}
      {(an.redundancy || an.components.length > 0) && (
        <Card className="border-blue-200 bg-blue-50/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Lightbulb className="size-4 text-blue-600" /> Insight
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-slate-700">
            {an.redundancy && <p>{an.redundancy.message}</p>}
            {an.components.length > 0 && (
              <div>
                <p className="mb-1">The network splits into {an.components.length} independent sub-networks, each solved on its own:</p>
                <ul className="space-y-0.5">
                  {an.components.map((c, i) => (
                    <li key={i} className="flex items-center gap-2">
                      <span className="font-medium">{`{${c.junctionNames.join(", ")}}`}</span>
                      <Badge variant={c.status === "none" ? "red" : c.status === "infinite" ? "amber" : "green"}>
                        {c.status === "infinite" ? `${c.freeVars} free` : c.status === "none" ? "no solution" : c.status === "determined" ? "verification only" : "unique"}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ------------------------------------------------------------ warnings / notes */}
      {notes.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Notes</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1.5">
              {notes.map((n, i) => (
                <li key={i} className={cn("flex gap-2 text-sm", n.level === "warning" ? "text-amber-800" : "text-slate-600")}>
                  {n.level === "warning" ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" /> : <Info className="mt-0.5 size-4 shrink-0 text-slate-400" />}
                  {n.roadId ? (
                    <button className="text-left hover:underline" onClick={() => onSelectRoad(n.roadId!)}>
                      {n.message}
                    </button>
                  ) : (
                    <span>{n.message}</span>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function RoadStatus({ known, constant, negative, over, free }: { known: boolean; constant: boolean; negative: boolean; over: boolean; free: boolean }) {
  if (known) return <Badge>Known</Badge>;
  if (negative) return <Badge variant="red">⚠ Negative</Badge>;
  if (over) return <Badge variant="red">Over capacity</Badge>;
  if (free) return <Badge variant="amber">Free</Badge>;
  if (!constant) return <Badge variant="amber">Depends</Badge>;
  return <Badge variant="green">Solved</Badge>;
}
