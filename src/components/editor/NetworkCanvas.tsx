/**
 * NetworkCanvas — interactive road-network editor built on React Flow.
 *
 *  - Junctions are circular nodes. Drag from the blue dot to another junction to add a road.
 *  - External (entry/exit) roads end in a small "stub" node outside the junction.
 *  - Roads are custom "floating" edges so parallel / opposite roads curve apart.
 *  - After solving, edge thickness ∝ |flow| and negative flows turn red.
 */
import { memo, useCallback, useEffect } from "react";
import {
  Background,
  BaseEdge,
  type Connection,
  Controls,
  type Edge,
  type EdgeProps,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  type Node,
  type NodeProps,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useConnection,
  useEdgesState,
  useInternalNode,
  useNodesState,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ArrowDownToLine, ArrowUpFromLine, CircleCheck, CircleX, Maximize, Plus } from "lucide-react";
import { toast } from "sonner";
import { OUTSIDE, type Network, type Road, capacityTextOf, roadDisplayName, valueTextOf } from "@/lib/network";
import { type RoadView } from "@/lib/view";
import { JUNCTION_SIZE, STUB_H, STUB_W, stubPositions } from "@/lib/layout";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";


// ---------------------------------------------------------------------------
// Node types
// ---------------------------------------------------------------------------

type JunctionData = { name: string; balanced?: boolean; isolated?: boolean };
type StubData = { kind: "in" | "out"; label: string };
type JunctionNodeT = Node<JunctionData, "junction">;
type StubNodeT = Node<StubData, "stub">;

const JunctionNode = memo(function JunctionNode({ id, data, selected }: NodeProps<JunctionNodeT>) {
  const connecting = useConnection((c) => c.inProgress);
  return (
    <div
      className={cn(
        "relative flex items-center justify-center rounded-full border-[3px] bg-white text-lg font-bold text-slate-800 shadow-md transition-shadow",
        selected ? "border-blue-600 ring-4 ring-blue-200" : "border-slate-700",
        data.isolated && "border-dashed border-amber-500",
      )}
      style={{ width: JUNCTION_SIZE, height: JUNCTION_SIZE }}
      title={`Junction ${data.name}`}
    >
      {data.name}
      {data.balanced !== undefined && (
        <span className="absolute -right-1 -top-1 rounded-full bg-white" aria-label={data.balanced ? "balanced" : "not balanced"}>
          {data.balanced ? <CircleCheck className="size-5 text-emerald-600" /> : <CircleX className="size-5 text-red-600" />}
        </span>
      )}
      {/* Invisible full-size target: drop a connection anywhere on the junction. */}
      <Handle
        type="target"
        position={Position.Top}
        isConnectableStart={false}
        style={{ left: 0, top: 0, transform: "none", width: "100%", height: "100%", borderRadius: "50%", opacity: 0, border: 0, pointerEvents: connecting ? "all" : "none" }}
      />
      {/* Visible source dot: drag from here to create a road. */}
      <Handle
        id={`${id}-src`}
        type="source"
        position={Position.Right}
        title="Drag to another junction to add a road"
        style={{ width: 14, height: 14, background: "#2563eb", border: "2px solid white", right: -7 }}
      />
    </div>
  );
});

const StubNode = memo(function StubNode({ data, selected }: NodeProps<StubNodeT>) {
  const hidden = { opacity: 0, width: 1, height: 1, minWidth: 0, minHeight: 0, border: 0, left: "50%", top: "50%", pointerEvents: "none" as const };
  return (
    <div
      className={cn(
        "flex items-center justify-center gap-1 rounded-full border-2 text-[11px] font-bold uppercase tracking-wide shadow-sm",
        data.kind === "in" ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-violet-600 bg-violet-50 text-violet-800",
        selected && "ring-4 ring-blue-200",
      )}
      style={{ width: STUB_W, height: STUB_H }}
      title={data.label}
    >
      {data.kind === "in" ? <ArrowDownToLine className="size-3.5" /> : <ArrowUpFromLine className="size-3.5" />}
      {data.kind === "in" ? "In" : "Out"}
      <Handle type="source" position={Position.Top} isConnectable={false} style={hidden} />
      <Handle type="target" position={Position.Top} isConnectable={false} style={hidden} />
    </div>
  );
});

// ---------------------------------------------------------------------------
// Edge type: floating curved road with a value / variable label
// ---------------------------------------------------------------------------

type RoadEdgeData = {
  offset: number;
  label: string;
  roadName: string;
  tone: "known" | "unknown" | "negative" | "invalid" | "solved";
  width: number;
  capacity?: string;
  over?: boolean;
  onSelect: (id: string) => void;
};
type RoadEdgeT = Edge<RoadEdgeData, "road">;

/** Where the segment from the node centre toward (px,py) leaves the node's outline. */
function borderPoint(node: ReturnType<typeof useInternalNode>, px: number, py: number) {
  if (!node) return { x: 0, y: 0 };
  const w = node.measured.width ?? JUNCTION_SIZE;
  const h = node.measured.height ?? JUNCTION_SIZE;
  const cx = node.internals.positionAbsolute.x + w / 2;
  const cy = node.internals.positionAbsolute.y + h / 2;
  const dx = px - cx;
  const dy = py - cy;
  const len = Math.hypot(dx, dy) || 1;
  if (node.type === "junction") {
    const r = w / 2 + 3;
    return { x: cx + (dx / len) * r, y: cy + (dy / len) * r };
  }
  // Rectangle (stub): scale the direction until it hits the box.
  const sx = Math.abs(dx) > 0 ? w / 2 / Math.abs(dx) : Infinity;
  const sy = Math.abs(dy) > 0 ? h / 2 / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return { x: cx + dx * s + (dx / len) * 2, y: cy + dy * s + (dy / len) * 2 };
}

const TONE: Record<RoadEdgeData["tone"], { stroke: string; chip: string }> = {
  known: { stroke: "#475569", chip: "border-slate-300 bg-white text-slate-800" },
  unknown: { stroke: "#2563eb", chip: "border-blue-300 bg-blue-50 text-blue-700" },
  solved: { stroke: "#2563eb", chip: "border-blue-300 bg-blue-50 text-blue-800" },
  negative: { stroke: "#dc2626", chip: "border-red-400 bg-red-50 text-red-700" },
  invalid: { stroke: "#dc2626", chip: "border-red-400 bg-red-50 text-red-700 border-dashed" },
};

function RoadEdge({ id, source, target, data, selected, markerEnd }: EdgeProps<RoadEdgeT>) {
  const s = useInternalNode(source);
  const t = useInternalNode(target);
  if (!s || !t || !data) return null;
  const center = (n: NonNullable<typeof s>) => ({
    x: n.internals.positionAbsolute.x + (n.measured.width ?? JUNCTION_SIZE) / 2,
    y: n.internals.positionAbsolute.y + (n.measured.height ?? JUNCTION_SIZE) / 2,
  });
  const a = center(s);
  const b = center(t);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  // Control point pushed sideways by `offset` so parallel roads don't overlap.
  const cx = (a.x + b.x) / 2 + (-dy / len) * data.offset * 2;
  const cy = (a.y + b.y) / 2 + (dx / len) * data.offset * 2;
  const p0 = borderPoint(s, cx, cy);
  const p2 = borderPoint(t, cx, cy);
  const path = `M ${p0.x} ${p0.y} Q ${cx} ${cy} ${p2.x} ${p2.y}`;
  const lx = 0.25 * p0.x + 0.5 * cx + 0.25 * p2.x;
  const ly = 0.25 * p0.y + 0.5 * cy + 0.25 * p2.y;
  const tone = TONE[data.tone];
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} interactionWidth={22} style={{ stroke: tone.stroke, strokeWidth: selected ? data.width + 1.5 : data.width, opacity: selected ? 1 : 0.9 }} />
      <EdgeLabelRenderer>
        <button
          type="button"
          className={cn(
            "nodrag nopan absolute rounded-md border px-1.5 py-0.5 font-mono text-[12px] font-semibold shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
            tone.chip,
            selected && "ring-2 ring-blue-400",
          )}
          style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)`, pointerEvents: "all", zIndex: 1001 }}
          onClick={() => data.onSelect(id)}
          aria-label={`Edit road ${data.roadName}: ${data.label}`}
        >
          {data.label}
          {data.capacity && <span className={cn("ml-1 font-normal", data.over ? "text-red-600" : "text-slate-500")}>/ {data.capacity}</span>}
        </button>
      </EdgeLabelRenderer>
    </>
  );
}

const nodeTypes = { junction: JunctionNode, stub: StubNode };
const edgeTypes = { road: RoadEdge };

// ---------------------------------------------------------------------------
// Network → React Flow nodes / edges
// ---------------------------------------------------------------------------

interface CanvasProps {
  network: Network;
  views: Record<string, RoadView>;
  balance: Record<string, boolean>;
  isolated: Set<string>;
  solved: boolean;
  selectedRoadId: string | null;
  onSelectRoad: (id: string) => void;
  onSelectJunction: (id: string) => void;
  onAddJunction: (pos: { x: number; y: number }) => void;
  onAddRoad: (road: Omit<Road, "id">) => string;
  onMove: (moves: { id: string; x: number; y: number }[]) => void;
  onDeleteJunctions: (ids: string[]) => void;
  onDeleteRoads: (ids: string[]) => void;
}

function CanvasInner(props: CanvasProps) {
  const { network, views, balance, isolated, solved, selectedRoadId } = props;
  const rf = useReactFlow();
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  // Rebuild nodes whenever the network changes (positions come from the model).
  useEffect(() => {
    const stubs = stubPositions(network);
    setNodes((prev) => {
      const sel = new Set(prev.filter((n) => n.selected).map((n) => n.id));
      const list: Node[] = network.junctions.map((j) => ({
        id: j.id,
        type: "junction",
        position: { x: j.x, y: j.y },
        data: { name: j.name, balanced: balance[j.id], isolated: isolated.has(j.id) } satisfies JunctionData,
        selected: sel.has(j.id),
        ariaLabel: `Junction ${j.name}`,
      }));
      const ids = new Set(network.junctions.map((j) => j.id));
      for (const r of network.roads) {
        const ext = r.from === OUTSIDE ? r.to : r.to === OUTSIDE ? r.from : null;
        if (!ext || ext === OUTSIDE || !ids.has(ext)) continue;
        const j = network.junctions.find((x) => x.id === ext)!;
        const pos = r.stubDx !== undefined && r.stubDy !== undefined ? { x: j.x + r.stubDx, y: j.y + r.stubDy } : stubs.get(r.id)!;
        list.push({
          id: `stub-${r.id}`,
          type: "stub",
          position: pos,
          data: { kind: r.from === OUTSIDE ? "in" : "out", label: roadDisplayName(network, r) } satisfies StubData,
          selected: sel.has(`stub-${r.id}`) || r.id === selectedRoadId,
        });
      }
      return list;
    });
  }, [network, balance, isolated, selectedRoadId, setNodes]);

  // Rebuild edges (labels / colours / widths come from the latest analysis).
  useEffect(() => {
    const ids = new Set(network.junctions.map((j) => j.id));
    const maxAbs = Math.max(1, ...Object.values(views).map((v) => (v.value ? Math.abs(v.value.valueOf()) : 0)));
    // Offsets for parallel and opposite roads between the same pair of junctions.
    const pairs = new Map<string, Road[]>();
    for (const r of network.roads) {
      if (r.from === OUTSIDE || r.to === OUTSIDE || r.from === r.to) continue;
      const key = [r.from, r.to].sort().join("|");
      if (!pairs.has(key)) pairs.set(key, []);
      pairs.get(key)!.push(r);
    }
    const offset = new Map<string, number>();
    for (const [key, group] of pairs) {
      const first = key.split("|")[0];
      group.forEach((r, i) => {
        const o = group.length === 1 ? 0 : (i - (group.length - 1) / 2) * 34;
        offset.set(r.id, r.from === first ? o : -o);
      });
    }
    setEdges((prev) => {
      const sel = new Set(prev.filter((e) => e.selected).map((e) => e.id));
      const out: Edge[] = [];
      for (const r of network.roads) {
        const okEnd = (e: string) => e === OUTSIDE || ids.has(e);
        if (r.from === r.to || !okEnd(r.from) || !okEnd(r.to)) continue;
        const v = views[r.id];
        let label: string;
        let tone: RoadEdgeData["tone"];
        if (v?.invalid) {
          label = r.known ? valueTextOf(r) || "?" : (v.varName ?? "?");
          tone = "invalid";
        } else if (r.known) {
          label = valueTextOf(r);
          tone = "known";
        } else if (v?.solved && v.exprText !== undefined) {
          label = `${v.varName} = ${v.exprText}`;
          tone = v.negative ? "negative" : "solved";
        } else {
          label = v?.varName ?? "x?";
          tone = "unknown";
        }
        const width = solved && v?.value ? 2 + (Math.abs(v.value.valueOf()) / maxAbs) * 8 : 2.5;
        const color = TONE[tone].stroke;
        const cap = capacityTextOf(r).trim();
        out.push({
          id: r.id,
          type: "road",
          source: r.from === OUTSIDE ? `stub-${r.id}` : r.from,
          target: r.to === OUTSIDE ? `stub-${r.id}` : r.to,
          sourceHandle: r.from !== OUTSIDE ? `${r.from}-src` : undefined,
          markerEnd: { type: MarkerType.ArrowClosed, color, markerUnits: "userSpaceOnUse", width: Math.round(14 + width * 1.4), height: Math.round(14 + width * 1.4) },
          selected: sel.has(r.id) || r.id === selectedRoadId,
          ariaLabel: `Road ${roadDisplayName(network, r)}`,
          data: {
            offset: offset.get(r.id) ?? 0,
            label,
            roadName: roadDisplayName(network, r),
            tone,
            width,
            capacity: cap || undefined,
            over: v?.overCapacity,
            onSelect: props.onSelectRoad,
          } satisfies RoadEdgeData,
        });
      }
      return out;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network, views, solved, selectedRoadId, setEdges]);

  const onConnect = useCallback(
    (c: Connection) => {
      if (!c.source || !c.target) return;
      if (c.source.startsWith("stub-") || c.target.startsWith("stub-")) {
        toast.info("Entry/exit stubs belong to their road. Add external roads from a junction's panel instead.");
        return;
      }
      if (c.source === c.target) {
        toast.error("Self-loop blocked", { description: "A road must connect two different junctions — a car leaving and re-entering the same junction adds nothing to the balance." });
        return;
      }
      const dup = network.roads.some((r) => r.from === c.source && r.to === c.target);
      props.onAddRoad({ from: c.source, to: c.target, label: "", known: false });
      const name = (id: string) => network.junctions.find((j) => j.id === id)?.name;
      toast.success(`Road ${name(c.source)} → ${name(c.target)} added as an unknown`, {
        description: dup ? "Note: this is a parallel road — it's counted separately from the existing one." : "Click its label to make it known or set a capacity.",
      });
    },
    [network, props],
  );

  const onNodeDragStop = useCallback(
    (_: unknown, _node: Node, dragged: Node[]) => props.onMove(dragged.map((n) => ({ id: n.id, x: Math.round(n.position.x), y: Math.round(n.position.y) }))),
    [props],
  );

  const addAtCenter = () => {
    const el = document.querySelector(".flowsense-canvas");
    const rect = el?.getBoundingClientRect();
    const p = rect ? rf.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }) : { x: 0, y: 0 };
    props.onAddJunction({ x: Math.round(p.x - JUNCTION_SIZE / 2 + (Math.random() - 0.5) * 60), y: Math.round(p.y - JUNCTION_SIZE / 2 + (Math.random() - 0.5) * 60) });
  };

  // Fit the view when a different network is loaded (junction set changes size a lot).
  const fitKey = `${network.name}|${network.junctions.length === 0}|${network.junctions[0]?.id ?? ""}`;
  useEffect(() => {
    const t = setTimeout(() => rf.fitView({ padding: 0.25, duration: 250 }), 60);
    return () => clearTimeout(t);
  }, [fitKey, rf]);

  return (
    <div className="flowsense-canvas relative h-full w-full">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeDragStop={onNodeDragStop}
        onNodeClick={(_, n) => (n.type === "stub" ? props.onSelectRoad(n.id.slice(5)) : props.onSelectJunction(n.id))}
        onEdgeClick={(_, e) => props.onSelectRoad(e.id)}
        onNodesDelete={(ns) => {
          const js = ns.filter((n) => n.type === "junction").map((n) => n.id);
          const stubs = ns.filter((n) => n.type === "stub").map((n) => n.id.slice(5));
          if (js.length) props.onDeleteJunctions(js);
          if (stubs.length) props.onDeleteRoads(stubs);
        }}
        onEdgesDelete={(es) => props.onDeleteRoads(es.map((e) => e.id))}
        deleteKeyCode={["Backspace", "Delete"]}
        connectionRadius={36}
        minZoom={0.1}
        fitView
        fitViewOptions={{ padding: 0.25 }}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={24} color="#e2e8f0" />
        <Controls showInteractive={false} />
        <Panel position="top-left" className="flex gap-2">
          <Button size="sm" variant="primary" onClick={addAtCenter}>
            <Plus /> Junction
          </Button>
          <Button size="sm" variant="outline" onClick={() => rf.fitView({ padding: 0.25, duration: 250 })} aria-label="Fit network to view">
            <Maximize /> Fit
          </Button>
        </Panel>
        <Panel position="bottom-right" className="hidden max-w-[260px] rounded-md border border-slate-200 bg-white/90 px-2.5 py-1.5 text-[11px] leading-snug text-slate-600 shadow-sm sm:block">
          Drag a junction's <span className="font-semibold text-blue-600">blue dot</span> onto another junction to add a road. Click a junction for entry/exit roads, a road label to edit it. Moving junctions only changes the drawing. <kbd className="rounded border px-1">Del</kbd> deletes the selection.
        </Panel>
      </ReactFlow>
    </div>
  );
}

export function NetworkCanvas(props: CanvasProps) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  );
}

