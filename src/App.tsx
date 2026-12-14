/**
 * App — wires the network model, the solver and the three panels together.
 *
 *   Left:   network editor (canvas or table)
 *   Middle: equations, augmented matrix, step-by-step RREF
 *   Right:  classification, flows, verification, physical checks
 *
 * The solver re-runs automatically 300 ms after the last edit (or instantly on "Solve").
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Fraction from "fraction.js";
import { toast } from "sonner";
import {
  BookOpen,
  Download,
  FileJson,
  FileSpreadsheet,
  FlaskConical,
  FolderOpen,
  Network as NetworkIcon,
  Play,
  Plus,
  RotateCcw,
  Save,
  Table2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { NetworkCanvas } from "@/components/editor/NetworkCanvas";
import { TableEditor } from "@/components/editor/TableEditor";
import { JunctionSheet, RoadSheet } from "@/components/editor/Sheets";
import { EquationsPanel } from "@/components/EquationsPanel";
import { ResultsPanel } from "@/components/ResultsPanel";
import { HowItWorksDialog, LoadDialog, SaveDialog, SelfTestDialog } from "@/components/Dialogs";
import { useNetwork } from "@/state/useNetwork";
import { type Network, emptyNetwork, parseNetworkJson } from "@/lib/network";
import { type Analysis, analyze, multiParamDefaults, physicalCheck, resultsCsv, verify } from "@/lib/analysis";
import { buildSystem } from "@/lib/equations";
import { PRESETS } from "@/lib/presets";
import { roadViews } from "@/lib/view";
import { validateNetwork } from "@/lib/validate";
import { loadCurrent, saveCurrent, saveNamed } from "@/lib/storage";
import { downloadText } from "@/lib/utils";

const DEBOUNCE_MS = 300;
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

/** analyze() is pure and tested, but never let a surprise take the page down. */
function safeAnalyze(net: Network): Analysis {
  try {
    return analyze(net);
  } catch (e) {
    console.error(e);
    return {
      status: "invalid",
      issues: [{ level: "error", message: `Internal solver error: ${(e as Error).message}. Try editing the network or loading a preset.` }],
      system: buildSystem({ junctions: [], roads: [] }),
      rref: null,
      params: [],
      freeVars: [],
      solution: null,
      flows: {},
      inconsistency: null,
      redundancy: null,
      components: [],
      feasibility: null,
      defaultSample: [],
      headline: "Something went wrong while solving.",
      rankExplanation: "",
    };
  }
}

const fileSafe = (s: string) => s.replace(/[^A-Za-z0-9 _.-]+/g, "").trim().replace(/\s+/g, "-") || "network";

export default function App() {
  const api = useNetwork(() => loadCurrent() ?? PRESETS[0].build());
  const { network, setNetwork } = api;

  // ---- debounced auto-solve -------------------------------------------------
  const [solvedNet, setSolvedNet] = useState(network);
  useEffect(() => {
    const t = setTimeout(() => setSolvedNet(network), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [network]);
  useEffect(() => saveCurrent(solvedNet), [solvedNet]);
  const analysis = useMemo(() => safeAnalyze(solvedNet), [solvedNet]);
  // Counts re-solves whose maths actually changed (moving a junction doesn't count).
  const mathKey = useMemo(() => JSON.stringify({ r: solvedNet.roads.map(({ stubDx: _a, stubDy: _b, ...r }) => r), j: solvedNet.junctions.map((j) => [j.id, j.name]) }), [solvedNet]);
  const [version, setVersion] = useState(0);
  useEffect(() => setVersion((v) => v + 1), [mathKey]);

  // ---- free-parameter values (sliders) --------------------------------------
  const [sampleState, setSample] = useState<Fraction[]>(analysis.defaultSample);
  useEffect(() => setSample(analysis.defaultSample), [analysis]);
  const k = analysis.params.length;
  const sample = sampleState.length === k ? sampleState : analysis.defaultSample;

  const sliderRange = useMemo(() => {
    if (analysis.status !== "infinite") return [];
    const biggest = Math.max(100, ...Object.values(analysis.flows).map((a) => Math.abs(a.c.valueOf())));
    const span = Math.ceil(biggest / 100) * 100;
    if (k === 1 && analysis.feasibility) {
      const { lo, hi, feasible } = analysis.feasibility;
      let min = lo ? lo.valueOf() : hi ? hi.valueOf() - span : -span;
      let max = hi ? hi.valueOf() : min + span;
      if (!feasible) [min, max] = [-span, span];
      const step = max - min <= 10 ? (max - min) / 100 || 1 : 1;
      return [{ min, max, step }];
    }
    return multiParamDefaults(analysis.flows, k).max.map((max) => ({ min: 0, max: Math.max(max, 1), step: max <= 10 ? 0.1 : 1 }));
  }, [analysis, k]);

  const views = useMemo(() => roadViews(network, analysis, sample), [network, analysis, sample]);
  const verification = useMemo(() => verify(analysis, sample), [analysis, sample]);
  const physical = useMemo(() => (analysis.status === "unique" || analysis.status === "infinite" ? physicalCheck(solvedNet, analysis, sample) : []), [solvedNet, analysis, sample]);
  const balance = useMemo(() => Object.fromEntries(verification.map((v) => [v.junctionId, v.symbolicOk && v.sampleOk])), [verification]);
  const isolated = useMemo(() => new Set(analysis.system.excludedJunctions), [analysis]);
  const solved = analysis.status === "unique" || analysis.status === "infinite" || analysis.status === "determined";

  // ---- selection & dialogs ----------------------------------------------------
  const [tab, setTab] = useState("canvas");
  const [roadId, setRoadId] = useState<string | null>(null);
  const [junctionId, setJunctionId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | "how" | "tests" | "save" | "load">(null);
  const [presetId, setPresetId] = useState(() => (loadCurrent() ? "" : PRESETS[0].id));
  const fileRef = useRef<HTMLInputElement>(null);
  const movedHintShown = useRef(false);
  const resultsRef = useRef<HTMLDivElement>(null);

  // Opening a road/junction always shows the canvas, where its panel lives.
  const selectRoad = useCallback((id: string) => {
    setJunctionId(null);
    setRoadId(id);
    setTab("canvas");
  }, []);
  const selectJunction = useCallback((id: string) => {
    setRoadId(null);
    setJunctionId(id);
    setTab("canvas");
  }, []);
  const closeRoad = useCallback(() => setRoadId(null), []);
  const closeJunction = useCallback(() => setJunctionId(null), []);
  // Close sheets whose object was deleted.
  useEffect(() => {
    if (roadId && !network.roads.some((r) => r.id === roadId)) setRoadId(null);
    if (junctionId && !network.junctions.some((j) => j.id === junctionId)) setJunctionId(null);
  }, [network, roadId, junctionId]);

  const loadNetwork = (net: Network, msg?: string) => {
    setRoadId(null);
    setJunctionId(null);
    setNetwork(net);
    setSolvedNet(net);
    if (msg) toast.success(msg);
  };

  // ---- top bar actions ----------------------------------------------------------
  const errorCount = analysis.issues.filter((i) => i.level === "error").length;
  const liveErrors = useMemo(() => validateNetwork(network).filter((i) => i.level === "error").length, [network]);

  const solveNow = () => {
    setSolvedNet(network);
    const an = safeAnalyze(network);
    const msg = {
      unique: "Unique solution found",
      infinite: `Infinitely many solutions (${an.params.length} free)`,
      none: "No solution — counts are inconsistent",
      determined: "Fully determined — verification only",
      empty: "Nothing to solve yet",
      invalid: "Fix input errors first",
    }[an.status];
    (an.status === "none" || an.status === "invalid" ? toast.error : toast.success)(msg);
    resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const reset = () => {
    const prev = network;
    loadNetwork(emptyNetwork());
    setPresetId("");
    toast("Network cleared", { action: { label: "Undo", onClick: () => loadNetwork(prev) } });
  };

  const exportJson = () => {
    downloadText(`flowsense-${fileSafe(network.name ?? "network")}.json`, JSON.stringify({ app: "FlowSense", version: 1, network }, null, 2), "application/json");
  };

  const exportCsv = () => {
    if (!Object.keys(analysis.flows).length) {
      toast.error("No results to export yet", { description: "Solve a network first." });
      return;
    }
    downloadText(`flowsense-results-${fileSafe(network.name ?? "network")}.csv`, resultsCsv(solvedNet, analysis, sample), "text/csv");
  };

  const importJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error("File is larger than 5 MB.");
      const text = await file.text();
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error("This file isn't valid JSON.");
      }
      const net = parseNetworkJson(data);
      loadNetwork(net, `Imported "${net.name}" (${net.junctions.length} junctions, ${net.roads.length} roads)`);
      setPresetId("");
    } catch (e) {
      toast.error("Import failed — your current work is unchanged", { description: (e as Error).message });
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const isEmpty = network.junctions.length === 0 && network.roads.length === 0;
  const selectedRoad = network.roads.find((r) => r.id === roadId) ?? null;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 lg:h-screen">
      {/* ------------------------------------------------------------------ top bar */}
      <header className="z-30 border-b lg:sticky lg:top-0 border-slate-200 bg-white/95 backdrop-blur">
        <div className="flex flex-wrap items-center gap-2 px-3 py-2">
          <div className="mr-2 flex items-center gap-2">
            <div className="flex size-9 items-center justify-center rounded-lg bg-blue-600 text-white">
              <NetworkIcon className="size-5" />
            </div>
            <div className="leading-tight">
              <h1 className="text-lg font-bold">FlowSense</h1>
              <p className="hidden text-xs text-slate-500 sm:block">City Traffic Flow Solver</p>
            </div>
          </div>

          <label htmlFor="preset" className="sr-only">
            Preset
          </label>
          <NativeSelect
            id="preset"
            className="w-56"
            value={presetId}
            onChange={(e) => {
              const p = PRESETS.find((x) => x.id === e.target.value);
              setPresetId(e.target.value);
              if (p) loadNetwork(p.build(), `Loaded preset: ${p.name}`);
            }}
          >
            <option value="">Presets…</option>
            {PRESETS.map((p, i) => (
              <option key={p.id} value={p.id}>
                {i + 1}. {p.name}
              </option>
            ))}
          </NativeSelect>

          <Button variant="primary" onClick={solveNow} disabled={liveErrors > 0} title={liveErrors ? `Fix ${liveErrors} input error(s) first` : "Solve now (also runs automatically)"}>
            <Play /> Solve
          </Button>
          {liveErrors > 0 && (
            <span className="text-xs font-medium text-red-600" role="status">
              {liveErrors} input error{liveErrors > 1 ? "s" : ""} — see results panel
            </span>
          )}
          <Button variant="outline" onClick={reset}>
            <RotateCcw /> Reset
          </Button>

          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <Button variant="ghost" size="sm" onClick={() => setDialog("save")}>
              <Save /> Save
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setDialog("load")}>
              <FolderOpen /> Load
            </Button>
            <Button variant="ghost" size="sm" onClick={() => fileRef.current?.click()}>
              <Upload /> Import
            </Button>
            <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => importJson(e.target.files?.[0])} aria-label="Import network JSON" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm">
                  <Download /> Export
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={exportJson}>
                  <FileJson /> Network as JSON
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={exportCsv} disabled={!Object.keys(analysis.flows).length}>
                  <FileSpreadsheet /> Results as CSV
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="outline" size="sm" onClick={() => setDialog("tests")}>
              <FlaskConical /> Self-Tests
            </Button>
            <Button variant="outline" size="sm" onClick={() => setDialog("how")}>
              <BookOpen /> How it works
            </Button>
          </div>
        </div>
      </header>

      {/* ------------------------------------------------------------------ panels */}
      <main className="grid flex-1 grid-cols-1 gap-3 p-3 lg:min-h-0 lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)_minmax(0,4fr)]">
        {/* Left: editor */}
        <section aria-label="Network editor" className="flex min-h-0 flex-col">
          <Card className="flex h-[480px] min-h-0 flex-col overflow-hidden lg:h-full">
            <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2">
                <TabsList>
                  <TabsTrigger value="canvas">
                    <NetworkIcon /> Canvas
                  </TabsTrigger>
                  <TabsTrigger value="table">
                    <Table2 /> Table
                  </TabsTrigger>
                </TabsList>
                <Input aria-label="Network name" className="h-8 min-w-0 flex-1 border-transparent font-semibold shadow-none hover:border-slate-300" value={network.name ?? ""} onChange={(e) => setNetwork((n) => ({ ...n, name: e.target.value }))} />
              </div>
              <TabsContent value="canvas" className="relative min-h-0 flex-1">
                <NetworkCanvas
                  network={network}
                  views={views}
                  balance={balance}
                  isolated={isolated}
                  solved={solved}
                  selectedRoadId={roadId}
                  onSelectRoad={selectRoad}
                  onSelectJunction={selectJunction}
                  onAddJunction={(pos) => selectJunction(api.addJunction(pos))}
                  onAddRoad={api.addRoad}
                  onMove={(moves) => {
                    api.moveNodes(moves);
                    if (!movedHintShown.current && moves.some((m) => !m.id.startsWith("stub-"))) {
                      movedHintShown.current = true;
                      toast.info("Junction moved", { description: "Positions only change the drawing. The equations depend on which roads connect which junctions — change a road's From/To to change the maths." });
                    }
                  }}
                  onDeleteJunctions={api.deleteJunctions}
                  onDeleteRoads={api.deleteRoads}
                />
                <RoadSheet network={network} road={selectedRoad} view={selectedRoad ? views[selectedRoad.id] : undefined} api={api} onClose={closeRoad} />
                <JunctionSheet network={network} junctionId={junctionId} api={api} onClose={closeJunction} onOpenRoad={selectRoad} />
                {isEmpty && <EmptyState onPreset={(i) => { setPresetId(PRESETS[i].id); loadNetwork(PRESETS[i].build(), `Loaded preset: ${PRESETS[i].name}`); }} onAdd={() => selectJunction(api.addJunction({ x: 0, y: 0 }))} />}
              </TabsContent>
              <TabsContent value="table" className="min-h-0 flex-1 overflow-auto">
                {isEmpty && <EmptyState inline onPreset={(i) => { setPresetId(PRESETS[i].id); loadNetwork(PRESETS[i].build()); }} onAdd={() => api.addJunction()} />}
                <TableEditor network={network} views={views} api={api} />
              </TabsContent>
            </Tabs>
          </Card>
        </section>

        {/* Middle: equations */}
        <section aria-label="Equations and steps" className="min-h-0 lg:overflow-y-auto lg:pr-1">
          <EquationsPanel network={solvedNet} analysis={analysis} />
        </section>

        {/* Right: results */}
        <section ref={resultsRef} aria-label="Results" className="min-h-0 scroll-mt-20 lg:overflow-y-auto lg:pr-1">
          <ResultsPanel
            network={solvedNet}
            analysis={analysis}
            views={views}
            sample={sample}
            setSample={setSample}
            sliderRange={sliderRange}
            verification={verification}
            physical={physical}
            onSelectRoad={selectRoad}
            version={version}
          />
        </section>
      </main>

      {/* ------------------------------------------------------------------ sheets & dialogs */}
      <HowItWorksDialog open={dialog === "how"} onOpenChange={(o) => setDialog(o ? "how" : null)} />
      <SelfTestDialog open={dialog === "tests"} onOpenChange={(o) => setDialog(o ? "tests" : null)} />
      <SaveDialog
        open={dialog === "save"}
        onOpenChange={(o) => setDialog(o ? "save" : null)}
        defaultName={network.name || "My network"}
        onSave={(name) => {
          try {
            saveNamed(name, network);
            setNetwork((n) => ({ ...n, name }));
            setDialog(null);
            toast.success(`Saved "${name}"`);
          } catch (e) {
            toast.error((e as Error).message);
          }
        }}
      />
      <LoadDialog
        open={dialog === "load"}
        onOpenChange={(o) => setDialog(o ? "load" : null)}
        onLoad={(s) => {
          loadNetwork(s.network, `Loaded "${s.name}"`);
          setPresetId("");
          setDialog(null);
        }}
      />
      {errorCount > 0 && <span className="sr-only">{errorCount} input errors</span>}
    </div>
  );
}

function EmptyState({ onPreset, onAdd, inline = false }: { onPreset: (i: number) => void; onAdd: () => void; inline?: boolean }) {
  return (
    <div className={inline ? "p-3" : "pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4"}>
      <div className="pointer-events-auto max-w-sm rounded-lg border border-slate-200 bg-white p-5 text-center shadow-lg">
        <NetworkIcon className="mx-auto mb-2 size-8 text-blue-600" />
        <h2 className="text-base font-semibold">No network yet</h2>
        <p className="mb-3 text-sm text-slate-600">Load a preset or add a junction to start.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="primary" onClick={() => onPreset(0)}>
            Load a preset
          </Button>
          <Button variant="outline" onClick={onAdd}>
            <Plus /> Add a junction
          </Button>
        </div>
      </div>
    </div>
  );
}
