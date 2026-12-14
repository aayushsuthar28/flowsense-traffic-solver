/**
 * EquationsPanel — the middle column: live junction equations, the augmented
 * matrix and a replayable step-by-step RREF.
 */
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, SkipBack, SkipForward } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tex } from "./Tex";
import { type Analysis } from "@/lib/analysis";
import { augmentedMatrix, balanceLatex, matrixLatex, standardLatex } from "@/lib/equations";
import { type Network, roadDisplayName } from "@/lib/network";
import { varLatex } from "@/lib/format";

export function EquationsPanel({ network, analysis }: { network: Network; analysis: Analysis }) {
  const { system, rref } = analysis;
  const n = system.variables.length;
  const [step, setStep] = useState(0);
  const steps = rref?.steps ?? [];

  // Jump back to the first step whenever the system changes shape.
  const sig = `${system.equations.length}x${n}:${steps.length}`;
  useEffect(() => setStep(0), [sig]);
  const current = steps[Math.min(step, Math.max(steps.length - 1, 0))];

  const matrix = useMemo(() => matrixLatex(augmentedMatrix(system), n), [system, n]);
  const roadOf = (roadId: string) => network.roads.find((r) => r.id === roadId);

  if (system.equations.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Junction equations</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-slate-500">Equations appear here as soon as a junction has a road.</CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <Card>
        <CardHeader>
          <CardTitle>Junction equations</CardTitle>
          <Badge variant="blue">
            {system.equations.length} eq · {n} unknown{n === 1 ? "" : "s"}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-1">
          <p className="mb-2 text-xs text-slate-500">At every junction: traffic in = traffic out. Rearranged so unknowns are on the left.</p>
          <ul className="divide-y divide-slate-100">
            {system.equations.map((e) => (
              <li key={e.junctionId} className="grid grid-cols-[2.25rem_1fr] items-baseline gap-x-2 py-1.5 text-[15px]">
                <span className="font-bold text-slate-700">{e.junctionName}</span>
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 overflow-x-auto">
                  <Tex math={balanceLatex(e)} />
                  <span className="text-slate-400">⇒</span>
                  <Tex math={standardLatex(e)} className="text-blue-900" />
                </div>
              </li>
            ))}
          </ul>
          {n > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2 text-xs">
              {system.variables.map((v) => {
                const r = roadOf(v.roadId);
                return (
                  <span key={v.index} className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-blue-800">
                    <Tex math={varLatex(v.index)} /> = {r ? roadDisplayName(network, r) : "?"}
                  </span>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Augmented matrix [A | b]</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto text-[15px]">
          <Tex math={matrix} block />
          <p className="text-xs text-slate-500">Row i = junction {system.equations.map((e, i) => `${i + 1}:${e.junctionName}`).join(", ")}. +1 = road enters, −1 = road leaves.</p>
        </CardContent>
      </Card>

      {rref && (
        <Accordion type="single" collapsible defaultValue="steps">
          <AccordionItem value="steps">
            <AccordionTrigger>
              <span className="flex items-center gap-2">
                Step-by-step RREF <Badge>{steps.length} steps</Badge>
              </span>
            </AccordionTrigger>
            <AccordionContent>
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                <Button size="icon" variant="outline" onClick={() => setStep(0)} disabled={step === 0} aria-label="First step">
                  <SkipBack />
                </Button>
                <Button size="sm" variant="outline" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
                  <ChevronLeft /> Prev
                </Button>
                <Button size="sm" variant="outline" onClick={() => setStep((s) => Math.min(steps.length - 1, s + 1))} disabled={step >= steps.length - 1}>
                  Next <ChevronRight />
                </Button>
                <Button size="icon" variant="outline" onClick={() => setStep(steps.length - 1)} disabled={step >= steps.length - 1} aria-label="Last step">
                  <SkipForward />
                </Button>
                <span className="ml-auto text-sm text-slate-500" aria-live="polite">
                  Step {Math.min(step, steps.length - 1) + 1} / {steps.length}
                </span>
              </div>
              {current && (
                <div className="space-y-2">
                  <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2">
                    <div className="font-mono text-[15px] font-semibold text-blue-900">{current.op}</div>
                    <div className="text-sm text-slate-700">{current.description}</div>
                  </div>
                  <div className="overflow-x-auto text-[15px]">
                    {current.matrix ? (
                      <Tex math={matrixLatex(current.matrix, n, current.rows, current.pivot ? [current.pivot] : [])} block />
                    ) : (
                      <p className="text-sm text-slate-500">Matrix snapshot omitted for this large network (memory guard). The final RREF is below.</p>
                    )}
                  </div>
                </div>
              )}
              <ol className="mt-3 max-h-48 space-y-0.5 overflow-y-auto border-t border-slate-100 pt-2 text-sm">
                {steps.map((s, i) => (
                  <li key={i}>
                    <button
                      className={`w-full rounded px-2 py-0.5 text-left font-mono text-xs hover:bg-slate-100 ${i === step ? "bg-blue-100 text-blue-900" : "text-slate-700"}`}
                      onClick={() => setStep(i)}
                    >
                      {i + 1}. {s.op}
                    </button>
                  </li>
                ))}
              </ol>
              {rref.snapshotsTruncated && (
                <div className="mt-2 overflow-x-auto">
                  <p className="text-xs font-semibold text-slate-600">Final RREF</p>
                  <Tex math={matrixLatex(rref.matrix, n)} block />
                </div>
              )}
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}
    </div>
  );
}
