/**
 * Dialogs: How it works, Self-tests, Save, Load.
 */
import { type ReactNode, useEffect, useState } from "react";
import { CheckCircle2, FlaskConical, Trash2, XCircle } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tex } from "./Tex";
import { runSelfTests, type TestResult } from "@/lib/selftest";
import { type SavedNetwork, deleteSaved, listSaved } from "@/lib/storage";

type DialogProps = { open: boolean; onOpenChange: (o: boolean) => void };

export function HowItWorksDialog({ open, onOpenChange }: DialogProps) {
  const steps: { title: string; body: ReactNode }[] = [
    {
      title: "1. Conservation of flow",
      body: (
        <>
          Cars don't appear or vanish at a junction, so at every junction <b>traffic in = traffic out</b>. Example at junction A: <Tex math="400 + x_4 = x_1" />.
        </>
      ),
    },
    {
      title: "2. Linear equations",
      body: (
        <>
          Each junction gives one equation. Unknown roads are the variables <Tex math="x_1, x_2, \dots" />; counted roads are numbers and move to the right-hand side. Stacking them gives the augmented matrix{" "}
          <Tex math="[A \mid b]" /> (+1 = road enters the junction, −1 = road leaves).
        </>
      ),
    },
    {
      title: "3. Gaussian elimination (RREF)",
      body: (
        <>
          Row operations — swap two rows, scale a row, subtract a multiple of one row from another — never change the solutions. We use them to reach Reduced Row Echelon Form, where each pivot variable can be read off
          directly. All arithmetic uses <b>exact fractions</b>, so <Tex math="\tfrac13" /> stays <Tex math="\tfrac13" /> and there is no rounding error.
        </>
      ),
    },
    {
      title: "4. Rank test (Rouché–Capelli)",
      body: (
        <ul className="list-disc space-y-0.5 pl-5">
          <li>
            <Tex math="\operatorname{rank}(A) < \operatorname{rank}([A|b])" /> → a row became <Tex math="0 = c" />: <b className="text-red-700">no solution</b> (the counts contradict each other).
          </li>
          <li>
            <Tex math="\operatorname{rank}(A) = \operatorname{rank}([A|b]) = n" /> → <b className="text-emerald-700">exactly one solution</b>.
          </li>
          <li>
            <Tex math="\operatorname{rank}(A) = \operatorname{rank}([A|b]) < n" /> → <b className="text-amber-700">infinitely many</b>: the non-pivot variables are free parameters <Tex math="t, s, \dots" />.
          </li>
        </ul>
      ),
    },
    {
      title: "5. Verification",
      body: <>The answer is substituted back into every original junction equation. With parameters, the t and s terms must cancel exactly (symbolic check), and we also check one sample value.</>,
    },
    {
      title: "6. Physical reality check",
      body: (
        <>
          Maths allows negative numbers, roads don't: a negative flow means cars driving the wrong way down a one-way street. We flag those, check capacities, and for one free variable compute the exact range
          (e.g. <Tex math="0 \le t \le 250" />) that keeps every road valid.
        </>
      ),
    },
    {
      title: "Why one equation is redundant",
      body: <>Adding every junction equation of a connected network cancels each internal road (it leaves one junction and enters another). What's left is "total in = total out" for the whole city, so one equation always follows from the others: rank ≤ junctions − 1.</>,
    },
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>How FlowSense works</DialogTitle>
        <DialogDescription>From traffic counts to a verified answer, in six steps.</DialogDescription>
        <div className="space-y-3 text-[15px] leading-relaxed text-slate-700">
          {steps.map((s) => (
            <section key={s.title}>
              <h3 className="font-semibold text-slate-900">{s.title}</h3>
              <div>{s.body}</div>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function SelfTestDialog({ open, onOpenChange }: DialogProps) {
  const [results, setResults] = useState<TestResult[] | null>(null);
  const [ms, setMs] = useState(0);
  const run = () => {
    const t0 = performance.now();
    setResults(runSelfTests());
    setMs(performance.now() - t0);
  };
  // Run automatically every time the dialog opens.
  useEffect(() => {
    if (open) run();
  }, [open]);
  const passed = results?.filter((r) => r.pass).length ?? 0;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogTitle>Self-tests</DialogTitle>
        <DialogDescription>Runs the four acceptance presets and the edge cases through the real solver, live.</DialogDescription>
        <div className="flex items-center gap-2">
          <Button variant="primary" onClick={run}>
            <FlaskConical /> Run self-tests
          </Button>
          {results && (
            <Badge variant={passed === results.length ? "green" : "red"} className="text-sm">
              {passed} / {results.length} passed · {ms.toFixed(0)} ms
            </Badge>
          )}
        </div>
        {results && (
          <ul className="divide-y rounded-md border">
            {results.map((r) => (
              <li key={r.name} className="flex gap-2 px-3 py-2">
                {r.pass ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 size-5 shrink-0 text-red-600" />}
                <div className="min-w-0 text-sm">
                  <div className="font-semibold text-slate-900">
                    {r.name} <span className={r.pass ? "text-emerald-700" : "text-red-700"}>{r.pass ? "PASS" : "FAIL"}</span>
                  </div>
                  <div className="text-slate-600">
                    <span className="font-medium">Expected:</span> {r.expected}
                  </div>
                  <div className="break-words font-mono text-xs text-slate-500">
                    <span className="font-sans font-medium text-slate-600">Actual:</span> {r.actual}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function SaveDialog({ open, onOpenChange, defaultName, onSave }: DialogProps & { defaultName: string; onSave: (name: string) => void }) {
  const [name, setName] = useState(defaultName);
  const exists = listSaved().some((s) => s.name === name.trim());
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setName(defaultName);
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-w-md">
        <DialogTitle>Save network</DialogTitle>
        <DialogDescription>Saved in this browser (localStorage).</DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) onSave(name.trim());
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="save-name">Name</Label>
            <Input id="save-name" autoFocus value={name} invalid={!name.trim()} onChange={(e) => setName(e.target.value)} />
            {!name.trim() && <p className="text-sm text-red-600">Enter a name.</p>}
            {exists && name.trim() && <p className="text-sm text-amber-700">A saved network with this name will be overwritten.</p>}
          </div>
          <Button type="submit" variant="primary" disabled={!name.trim()}>
            Save
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function LoadDialog({ open, onOpenChange, onLoad }: DialogProps & { onLoad: (s: SavedNetwork) => void }) {
  const [, force] = useState(0);
  const saved = open ? listSaved() : [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogTitle>Load a saved network</DialogTitle>
        <DialogDescription>Networks saved in this browser.</DialogDescription>
        {saved.length === 0 ? (
          <p className="text-sm text-slate-500">Nothing saved yet. Use Save to store the current network.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {saved.map((s) => (
              <li key={s.name} className="flex items-center gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{s.name}</div>
                  <div className="text-xs text-slate-500">
                    {s.network.junctions.length} junctions · {s.network.roads.length} roads · {new Date(s.savedAt).toLocaleString()}
                  </div>
                </div>
                <Button size="sm" variant="primary" onClick={() => onLoad(s)}>
                  Load
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Delete ${s.name}`}
                  onClick={() => {
                    deleteSaved(s.name);
                    force((x) => x + 1);
                  }}
                >
                  <Trash2 className="text-slate-500" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
