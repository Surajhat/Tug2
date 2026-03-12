"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  DrawingStroke,
  NodeType,
  Point,
  PortSide,
  WorkspaceEdge,
  WorkspaceNode,
  WorkspaceSnapshot,
} from "../types/workspace";

// ─── Constants ────────────────────────────────────────────────────────────────
const STORAGE_KEY = "infinite-canvas-workspace-v1";
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 3;
const NODE_CULL_MARGIN = 400;
const EDGE_CULL_MARGIN = 600;

// ─── Types ────────────────────────────────────────────────────────────────────
export type CanvasTool = "select" | "draw" | "text";

type WorldRect = { x: number; y: number; width: number; height: number };
type DragState = { nodeId: string; offsetX: number; offsetY: number };
type ConnectState = { from: { nodeId: string; side: PortSide }; pointer: Point };

// ─── Helpers ──────────────────────────────────────────────────────────────────
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const intersects = (a: WorldRect, b: WorldRect) =>
  a.x < b.x + b.width && a.x + a.width > b.x &&
  a.y < b.y + b.height && a.y + a.height > b.y;

const expandRect = (r: WorldRect, m: number): WorldRect => ({
  x: r.x - m, y: r.y - m, width: r.width + m * 2, height: r.height + m * 2,
});

const getWorldViewport = (w: number, h: number, panX: number, panY: number, zoom: number): WorldRect => ({
  x: -panX / zoom, y: -panY / zoom, width: w / zoom, height: h / zoom,
});

const smoothPath = (pts: Point[]): string => {
  if (!pts.length) return "";
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  if (pts.length === 2) return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2;
    const my = (pts[i].y + pts[i + 1].y) / 2;
    d += ` Q ${pts[i].x} ${pts[i].y} ${mx} ${my}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
};

const getPortPos = (node: WorkspaceNode, side: PortSide): Point => {
  switch (side) {
    case "left":   return { x: node.x,               y: node.y + node.height / 2 };
    case "right":  return { x: node.x + node.width,  y: node.y + node.height / 2 };
    case "top":    return { x: node.x + node.width / 2, y: node.y };
    case "bottom": return { x: node.x + node.width / 2, y: node.y + node.height };
  }
};

const edgePath = (from: Point, to: Point): string => {
  const c = Math.max(80, Math.abs(to.x - from.x) * 0.5);
  return `M ${from.x} ${from.y} C ${from.x + c} ${from.y}, ${to.x - c} ${to.y}, ${to.x} ${to.y}`;
};

// ─── Node factory ─────────────────────────────────────────────────────────────
const makeNode = (type: NodeType, x: number, y: number): WorkspaceNode => {
  const id = uid();
  switch (type) {
    case "figma":   return { id, type, x, y, width: 420, height: 260, title: "Figma Embed",  data: { url: "https://www.figma.com/embed?embed_host=share" } };
    case "drawing": return { id, type, x, y, width: 340, height: 240, title: "Drawing Node", data: { strokes: [] } };
    case "box":     return { id, type, x, y, width: 240, height: 140, title: "Diagram Box",  data: { text: "New step" } };
    case "widget":  return { id, type, x, y, width: 220, height: 130, title: "Widget",       data: { label: "Counter", value: 0 } };
    case "text":    return { id, type, x, y, width: 240, height: 80,  title: "Text",         data: { content: "", fontSize: 16, color: "#1e293b" } };
  }
};

const createInitialWorkspace = (): WorkspaceSnapshot => ({
  version: 1,
  viewport: { panX: 300, panY: 200, zoom: 1 },
  nodes: [
    makeNode("box",     100, 100),
    makeNode("drawing", 460,  80),
    makeNode("widget",  160, 320),
    makeNode("figma",   520, 310),
  ],
  edges: [],
  canvasStrokes: [],
});

const safeParseSnapshot = (raw: string): WorkspaceSnapshot | null => {
  try {
    const p = JSON.parse(raw) as WorkspaceSnapshot;
    if (p?.version === 1 && Array.isArray(p.nodes) && Array.isArray(p.edges) && typeof p.viewport?.zoom === "number") {
      return { ...p, canvasStrokes: Array.isArray(p.canvasStrokes) ? p.canvasStrokes : [] };
    }
    return null;
  } catch { return null; }
};

const loadInitialWorkspace = (): WorkspaceSnapshot => {
  if (typeof window === "undefined") return createInitialWorkspace();
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (!saved) return createInitialWorkspace();
  return safeParseSnapshot(saved) ?? createInitialWorkspace();
};

// ─── Canvas stroke layer (memoised to avoid re-renders on node drag) ──────────
const CanvasStrokesLayer = memo(function CanvasStrokesLayer({
  strokes, live,
}: { strokes: DrawingStroke[]; live: DrawingStroke | null }) {
  return (
    <svg
      style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, overflow: "visible", pointerEvents: "none" }}
    >
      {strokes.map((s) => (
        <path
          key={s.id}
          d={smoothPath(s.points)}
          stroke={s.color}
          strokeWidth={s.width}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {live && (
        <path
          d={smoothPath(live.points)}
          stroke={live.color}
          strokeWidth={live.width}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.85}
        />
      )}
    </svg>
  );
});

// ─── Node chrome ──────────────────────────────────────────────────────────────
type NodeChromeProps = {
  node: WorkspaceNode;
  selected: boolean;
  drawingMode: boolean;
  zoom: number;
  activeTool: CanvasTool;
  onSelect: (id: string) => void;
  onStartDrag: (node: WorkspaceNode, world: Point) => void;
  onStartConnect: (nodeId: string, side: PortSide, pointer: Point) => void;
  onUpdate: (nodeId: string, updater: (n: WorkspaceNode) => WorkspaceNode) => void;
  onUpdateDrawingStrokes: (nodeId: string, updater: (s: DrawingStroke[]) => DrawingStroke[]) => void;
  onWidgetIncrement: (nodeId: string, delta: number) => void;
  onDelete: (nodeId: string) => void;
  toWorld: (cx: number, cy: number) => Point;
};

function NodeChrome({
  node, selected, drawingMode, zoom, activeTool,
  onSelect, onStartDrag, onStartConnect,
  onUpdate, onUpdateDrawingStrokes, onWidgetIncrement, onDelete, toWorld,
}: NodeChromeProps) {
  const innerDrawRef = useRef<{ strokeId: string; points: Point[] } | null>(null);
  const isText = node.type === "text";

  const renderContent = () => {
    if (node.type === "figma") return (
      <div className="node-content">
        <input
          className="node-input"
          value={node.data.url}
          placeholder="Figma embed URL"
          onChange={(e) => onUpdate(node.id, (n) =>
            n.type === "figma" ? { ...n, data: { ...n.data, url: e.target.value } } : n
          )}
        />
        <iframe title={node.title} className="figma-frame" src={node.data.url} loading="lazy" allowFullScreen />
      </div>
    );

    if (node.type === "drawing") return (
      <div className="node-content">
        <div className="drawing-controls">
          <button
            className={`mini-btn${drawingMode ? " mini-btn-active" : ""}`}
            type="button"
            onClick={() => onSelect(node.id)}
          >
            {drawingMode ? "● Drawing" : "Draw"}
          </button>
          <button className="mini-btn" type="button" onClick={() => onUpdateDrawingStrokes(node.id, () => [])}>
            Clear
          </button>
        </div>
        <svg
          className="drawing-surface"
          onPointerDown={(e) => {
            if (!drawingMode) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const x = (e.clientX - rect.left) / zoom, y = (e.clientY - rect.top) / zoom;
            const strokeId = uid();
            innerDrawRef.current = { strokeId, points: [{ x, y }] };
            onUpdateDrawingStrokes(node.id, (s) => [...s, { id: strokeId, color: "#3b82f6", width: 2, points: [{ x, y }] }]);
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!drawingMode || !innerDrawRef.current) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const x = (e.clientX - rect.left) / zoom, y = (e.clientY - rect.top) / zoom;
            const { strokeId } = innerDrawRef.current;
            onUpdateDrawingStrokes(node.id, (s) => s.map((str) =>
              str.id === strokeId ? { ...str, points: [...str.points, { x, y }] } : str
            ));
          }}
          onPointerUp={() => { innerDrawRef.current = null; }}
        >
          {node.data.strokes.map((s) => (
            <path key={s.id} d={smoothPath(s.points)} stroke={s.color} strokeWidth={s.width} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          ))}
        </svg>
      </div>
    );

    if (node.type === "box") return (
      <div className="node-content">
        <textarea
          className="node-textarea"
          value={node.data.text}
          onChange={(e) => onUpdate(node.id, (n) =>
            n.type === "box" ? { ...n, data: { ...n.data, text: e.target.value } } : n
          )}
        />
      </div>
    );

    if (node.type === "text") return (
      <textarea
        className="text-node-area"
        value={node.data.content}
        placeholder="Type here…"
        autoFocus={selected}
        style={{ fontSize: node.data.fontSize, color: node.data.color }}
        onPointerDown={(e) => e.stopPropagation()}
        onChange={(e) => onUpdate(node.id, (n) =>
          n.type === "text" ? { ...n, data: { ...n.data, content: e.target.value } } : n
        )}
      />
    );

    return (
      <div className="node-content">
        <input
          className="node-input"
          value={node.data.label}
          onChange={(e) => onUpdate(node.id, (n) =>
            n.type === "widget" ? { ...n, data: { ...n.data, label: e.target.value } } : n
          )}
        />
        <div className="widget-row">
          <button className="mini-btn" type="button" onClick={() => onWidgetIncrement(node.id, -1)}>−</button>
          <strong>{node.data.value}</strong>
          <button className="mini-btn" type="button" onClick={() => onWidgetIncrement(node.id, 1)}>+</button>
        </div>
      </div>
    );
  };

  const ports: PortSide[] = ["left", "right", "top", "bottom"];
  const showPorts = activeTool === "select" && !isText;

  return (
    <div
      className={`workspace-node${isText ? " text-node" : ""}${selected ? " workspace-node-selected" : ""}`}
      style={{ left: node.x, top: node.y, width: node.width, height: node.height }}
      onPointerDown={(e) => {
        if (activeTool !== "select") return;
        onSelect(node.id);
        onStartDrag(node, toWorld(e.clientX, e.clientY));
      }}
    >
      {!isText && (
        <div className="node-header">
          <span>{node.title}</span>
          <button
            type="button"
            className="node-delete-btn"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onDelete(node.id)}
          >
            ×
          </button>
        </div>
      )}
      {renderContent()}
      {showPorts && ports.map((side) => (
        <button
          key={side}
          type="button"
          className={`port port-${side}`}
          data-port-node={node.id}
          data-port-side={side}
          onPointerDown={(e) => {
            e.stopPropagation();
            onStartConnect(node.id, side, toWorld(e.clientX, e.clientY));
          }}
        />
      ))}
      {isText && selected && (
        <button
          type="button"
          className="text-node-delete"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => onDelete(node.id)}
        >
          ×
        </button>
      )}
    </div>
  );
}

// ─── SVG icons ────────────────────────────────────────────────────────────────
const IcSelect = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
    <path d="M3.5 1.5l9.5 6.5-5 1.5-2.5 5.5z" fill="currentColor" />
  </svg>
);
const IcPen = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M11 2l3 3-8 8H3v-3L11 2z" />
    <path d="M9.5 3.5l3 3" />
  </svg>
);
const IcText = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
    <path d="M2 3h12v2.5H9.5V13h-3V5.5H2z" />
  </svg>
);
const IcBox = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    <rect x="2" y="4" width="12" height="9" rx="2" />
  </svg>
);
const IcFigma = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="2" width="12" height="12" rx="2" />
    <path d="M5 7l-2 2 2 2M11 7l2 2-2 2" />
  </svg>
);
const IcWidget = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    <path d="M2 5h7M11 5h3" />
    <circle cx="9.5" cy="5" r="2" />
    <path d="M2 11h3M7 11h7" />
    <circle cx="5.5" cy="11" r="2" />
  </svg>
);
const IcErase = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M13 4.5L7.5 10l-2.5 3H10l4.5-5.5-1.5-3z" />
    <path d="M10 7l2 2" />
    <path d="M2 13h12" />
  </svg>
);
const IcExport = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M8 2v9M5 8l3 3 3-3" />
    <path d="M2 13h12" />
  </svg>
);
const IcImport = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M8 11V2M5 5l3-3 3 3" />
    <path d="M2 13h12" />
  </svg>
);
const IcReset = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3.5 8a4.5 4.5 0 1 0 .9-2.7" />
    <path d="M3.5 3v3h3" />
  </svg>
);

// ─── Main component ───────────────────────────────────────────────────────────
export default function InfiniteCanvasWorkspace() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot>(loadInitialWorkspace);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<CanvasTool>("select");
  const [dragging, setDragging] = useState<DragState | null>(null);
  const [panning, setPanning] = useState<{
    startClientX: number; startClientY: number; startPanX: number; startPanY: number;
  } | null>(null);
  const [connecting, setConnecting] = useState<ConnectState | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 1200, height: 800 });
  const [importValue, setImportValue] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [liveStroke, setLiveStroke] = useState<DrawingStroke | null>(null);

  const canvasDrawRef = useRef<DrawingStroke | null>(null);

  // ── Derived helpers ────────────────────────────────────────────────────────
  const toWorld = useCallback((clientX: number, clientY: number): Point => {
    const rect = containerRef.current?.getBoundingClientRect();
    return {
      x: (clientX - (rect?.left ?? 0) - workspace.viewport.panX) / workspace.viewport.zoom,
      y: (clientY - (rect?.top  ?? 0) - workspace.viewport.panY) / workspace.viewport.zoom,
    };
  }, [workspace.viewport.panX, workspace.viewport.panY, workspace.viewport.zoom]);

  // ── Resize observer ────────────────────────────────────────────────────────
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      const e = entries[0];
      if (!e) return;
      setViewportSize({ width: e.contentRect.width, height: e.contentRect.height });
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // ── Autosave ───────────────────────────────────────────────────────────────
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
  }, [workspace]);

  // ── Keyboard shortcuts ─────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "Escape" || e.key.toLowerCase() === "v") setActiveTool("select");
      if (e.key.toLowerCase() === "d") setActiveTool("draw");
      if (e.key.toLowerCase() === "t") setActiveTool("text");
      if ((e.key === "Delete" || e.key === "Backspace") && selectedNodeId) {
        setWorkspace((prev) => ({
          ...prev,
          nodes: prev.nodes.filter((n) => n.id !== selectedNodeId),
          edges: prev.edges.filter((ed) => ed.from.nodeId !== selectedNodeId && ed.to.nodeId !== selectedNodeId),
        }));
        setSelectedNodeId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedNodeId]);

  // ── Viewport memos ─────────────────────────────────────────────────────────
  const worldViewport = useMemo(
    () => getWorldViewport(viewportSize.width, viewportSize.height, workspace.viewport.panX, workspace.viewport.panY, workspace.viewport.zoom),
    [viewportSize.width, viewportSize.height, workspace.viewport.panX, workspace.viewport.panY, workspace.viewport.zoom],
  );

  const visibleNodes = useMemo(() => {
    const cull = expandRect(worldViewport, NODE_CULL_MARGIN);
    return workspace.nodes.filter((n) => intersects({ x: n.x, y: n.y, width: n.width, height: n.height }, cull));
  }, [workspace.nodes, worldViewport]);

  const visibleNodeIds = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);

  const nodesById = useMemo(() => {
    const m = new Map<string, WorkspaceNode>();
    workspace.nodes.forEach((n) => m.set(n.id, n));
    return m;
  }, [workspace.nodes]);

  const visibleEdges = useMemo(() => {
    const cull = expandRect(worldViewport, EDGE_CULL_MARGIN);
    return workspace.edges.filter((edge) => {
      const fn = nodesById.get(edge.from.nodeId), tn = nodesById.get(edge.to.nodeId);
      if (!fn || !tn) return false;
      if (visibleNodeIds.has(fn.id) || visibleNodeIds.has(tn.id)) return true;
      const f = getPortPos(fn, edge.from.side), t = getPortPos(tn, edge.to.side);
      return intersects({ x: Math.min(f.x, t.x), y: Math.min(f.y, t.y), width: Math.abs(t.x - f.x), height: Math.abs(t.y - f.y) }, cull);
    });
  }, [workspace.edges, nodesById, visibleNodeIds, worldViewport]);

  // ── Global pointer events ──────────────────────────────────────────────────
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (dragging) {
        const world = toWorld(e.clientX, e.clientY);
        setWorkspace((prev) => ({
          ...prev,
          nodes: prev.nodes.map((n) =>
            n.id === dragging.nodeId ? { ...n, x: world.x - dragging.offsetX, y: world.y - dragging.offsetY } : n
          ),
        }));
      }
      if (panning) {
        const dx = e.clientX - panning.startClientX, dy = e.clientY - panning.startClientY;
        setWorkspace((prev) => ({
          ...prev,
          viewport: { ...prev.viewport, panX: panning.startPanX + dx, panY: panning.startPanY + dy },
        }));
      }
      if (connecting) {
        setConnecting((prev) => prev ? { ...prev, pointer: toWorld(e.clientX, e.clientY) } : null);
      }
      if (canvasDrawRef.current) {
        const world = toWorld(e.clientX, e.clientY);
        canvasDrawRef.current.points.push(world);
        setLiveStroke({ ...canvasDrawRef.current, points: [...canvasDrawRef.current.points] });
      }
    };

    const onUp = (e: PointerEvent) => {
      if (connecting) {
        const target = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-port-node]") as HTMLElement | null;
        if (target) {
          const nodeId = target.dataset.portNode;
          const side = target.dataset.portSide as PortSide | undefined;
          if (nodeId && side && (nodeId !== connecting.from.nodeId || side !== connecting.from.side)) {
            const edge: WorkspaceEdge = { id: uid(), from: connecting.from, to: { nodeId, side } };
            setWorkspace((prev) => ({ ...prev, edges: [...prev.edges, edge] }));
          }
        }
      }
      if (canvasDrawRef.current) {
        const stroke = canvasDrawRef.current;
        if (stroke.points.length > 1) {
          setWorkspace((prev) => ({ ...prev, canvasStrokes: [...prev.canvasStrokes, stroke] }));
        }
        canvasDrawRef.current = null;
        setLiveStroke(null);
      }
      setDragging(null);
      setPanning(null);
      setConnecting(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [connecting, dragging, panning, toWorld]);

  // ── Handlers ───────────────────────────────────────────────────────────────
  const updateNode = useCallback((nodeId: string, updater: (n: WorkspaceNode) => WorkspaceNode) => {
    setWorkspace((prev) => ({ ...prev, nodes: prev.nodes.map((n) => n.id === nodeId ? updater(n) : n) }));
  }, []);

  const updateDrawingStrokes = useCallback((nodeId: string, updater: (s: DrawingStroke[]) => DrawingStroke[]) => {
    setWorkspace((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => {
        if (n.id !== nodeId || n.type !== "drawing") return n;
        return { ...n, data: { ...n.data, strokes: updater(n.data.strokes) } };
      }),
    }));
  }, []);

  const deleteNode = useCallback((nodeId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => n.id !== nodeId),
      edges: prev.edges.filter((e) => e.from.nodeId !== nodeId && e.to.nodeId !== nodeId),
    }));
    setSelectedNodeId((id) => id === nodeId ? null : id);
  }, []);

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    const prev = workspace.viewport.zoom;
    const next = clamp(prev * (e.deltaY < 0 ? 1.1 : 0.9), MIN_ZOOM, MAX_ZOOM);
    if (next === prev) return;
    const wx = (px - workspace.viewport.panX) / prev, wy = (py - workspace.viewport.panY) / prev;
    setWorkspace((s) => ({ ...s, viewport: { zoom: next, panX: px - wx * next, panY: py - wy * next } }));
  };

  const addNode = (type: NodeType) => {
    const node = makeNode(type, worldViewport.x + worldViewport.width / 2 - 100, worldViewport.y + worldViewport.height / 2 - 60);
    setWorkspace((prev) => ({ ...prev, nodes: [...prev.nodes, node] }));
    setSelectedNodeId(node.id);
  };

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const world = toWorld(e.clientX, e.clientY);
    if (activeTool === "text") {
      const node = makeNode("text", world.x - 120, world.y - 40);
      setWorkspace((prev) => ({ ...prev, nodes: [...prev.nodes, node] }));
      setSelectedNodeId(node.id);
      setActiveTool("select");
      return;
    }
    if (activeTool === "draw") {
      const stroke: DrawingStroke = { id: uid(), color: "#1e293b", width: 2.5, points: [world] };
      canvasDrawRef.current = stroke;
      setLiveStroke({ ...stroke });
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(workspace, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "workspace.json"; a.click();
    URL.revokeObjectURL(url);
  };

  const importJson = () => {
    const parsed = safeParseSnapshot(importValue);
    if (!parsed) { alert("Invalid workspace JSON"); return; }
    setWorkspace(parsed);
    setImportOpen(false);
  };

  const toScreen = (w: Point) => ({
    x: w.x * workspace.viewport.zoom + workspace.viewport.panX,
    y: w.y * workspace.viewport.zoom + workspace.viewport.panY,
  });

  // ── Render ─────────────────────────────────────────────────────────────────
  const canvasCursor = activeTool === "draw" ? "crosshair" : activeTool === "text" ? "text" : undefined;

  return (
    <div className="workspace-root">
      <div
        ref={containerRef}
        className="canvas-container"
        style={{ cursor: canvasCursor }}
        onWheel={onWheel}
        onPointerDown={(e) => {
          if (activeTool !== "select") return;
          if (e.target !== e.currentTarget) return;
          setSelectedNodeId(null);
          setPanning({ startClientX: e.clientX, startClientY: e.clientY, startPanX: workspace.viewport.panX, startPanY: workspace.viewport.panY });
        }}
      >
        {/* Tool capture overlay (draw / text modes) */}
        {activeTool !== "select" && (
          <div
            className="tool-capture-overlay"
            style={{ cursor: canvasCursor }}
            onPointerDown={handleOverlayPointerDown}
          />
        )}

        {/* Edges */}
        <svg className="edge-layer" width={viewportSize.width} height={viewportSize.height}>
          {visibleEdges.map((edge) => {
            const fn = nodesById.get(edge.from.nodeId), tn = nodesById.get(edge.to.nodeId);
            if (!fn || !tn) return null;
            const f = toScreen(getPortPos(fn, edge.from.side)), t = toScreen(getPortPos(tn, edge.to.side));
            return <path key={edge.id} d={edgePath(f, t)} className="edge-path" />;
          })}
          {connecting && (() => {
            const fn = nodesById.get(connecting.from.nodeId);
            if (!fn) return null;
            const f = toScreen(getPortPos(fn, connecting.from.side));
            const t = toScreen(connecting.pointer);
            return <path d={edgePath(f, t)} className="edge-path edge-preview" />;
          })()}
        </svg>

        {/* World layer */}
        <div
          className="world-layer"
          style={{ transform: `translate(${workspace.viewport.panX}px,${workspace.viewport.panY}px) scale(${workspace.viewport.zoom})` }}
        >
          <CanvasStrokesLayer strokes={workspace.canvasStrokes} live={liveStroke} />
          {visibleNodes.map((node) => (
            <NodeChrome
              key={node.id}
              node={node}
              selected={selectedNodeId === node.id}
              drawingMode={selectedNodeId === node.id && node.type === "drawing"}
              zoom={workspace.viewport.zoom}
              activeTool={activeTool}
              toWorld={toWorld}
              onSelect={setSelectedNodeId}
              onStartDrag={(n, world) => setDragging({ nodeId: n.id, offsetX: world.x - n.x, offsetY: world.y - n.y })}
              onStartConnect={(nodeId, side, pointer) => setConnecting({ from: { nodeId, side }, pointer })}
              onUpdate={updateNode}
              onUpdateDrawingStrokes={updateDrawingStrokes}
              onWidgetIncrement={(nodeId, delta) => {
                setWorkspace((prev) => ({
                  ...prev,
                  nodes: prev.nodes.map((n) =>
                    n.id === nodeId && n.type === "widget"
                      ? { ...n, data: { ...n.data, value: n.data.value + delta } }
                      : n
                  ),
                }));
              }}
              onDelete={deleteNode}
            />
          ))}
        </div>

        {/* Glassmorphism Toolbox */}
        <div className="toolbox">
          {/* Tool group */}
          <div className="tb-group">
            <button
              type="button"
              title="Select  (V)"
              className={`tb-btn${activeTool === "select" ? " tb-btn-active" : ""}`}
              onClick={() => setActiveTool("select")}
            ><IcSelect /></button>
            <button
              type="button"
              title="Draw  (D)"
              className={`tb-btn${activeTool === "draw" ? " tb-btn-active" : ""}`}
              onClick={() => setActiveTool("draw")}
            ><IcPen /></button>
            <button
              type="button"
              title="Text  (T)"
              className={`tb-btn${activeTool === "text" ? " tb-btn-active" : ""}`}
              onClick={() => setActiveTool("text")}
            ><IcText /></button>
          </div>

          <div className="tb-divider" />

          {/* Add-node group */}
          <div className="tb-group">
            <button type="button" title="Diagram Box" className="tb-btn" onClick={() => addNode("box")}><IcBox /></button>
            <button type="button" title="Figma Embed" className="tb-btn" onClick={() => addNode("figma")}><IcFigma /></button>
            <button type="button" title="Widget"      className="tb-btn" onClick={() => addNode("widget")}><IcWidget /></button>
          </div>

          <div className="tb-divider" />

          {/* Action group */}
          <div className="tb-group">
            <button
              type="button"
              title="Clear canvas strokes"
              className="tb-btn"
              onClick={() => setWorkspace((prev) => ({ ...prev, canvasStrokes: [] }))}
            ><IcErase /></button>
            <button type="button" title="Export JSON" className="tb-btn" onClick={exportJson}><IcExport /></button>
            <button
              type="button"
              title="Import JSON"
              className="tb-btn"
              onClick={() => { setImportValue(JSON.stringify(workspace, null, 2)); setImportOpen(true); }}
            ><IcImport /></button>
            <button type="button" title="Reset demo" className="tb-btn" onClick={() => setWorkspace(createInitialWorkspace())}><IcReset /></button>
          </div>
        </div>

        {/* Zoom badge */}
        <div className="zoom-badge">
          {Math.round(workspace.viewport.zoom * 100)}%
        </div>

        {/* Tool hint */}
        {activeTool !== "select" && (
          <div className="tool-hint">
            {activeTool === "draw" ? "Click and drag to draw · Esc to exit" : "Click anywhere to place text · Esc to exit"}
          </div>
        )}

        {/* Viewport debug */}
        <div className="viewport-debug">
          {visibleNodes.length}/{workspace.nodes.length} nodes
        </div>
      </div>

      {importOpen && (
        <div className="modal-backdrop">
          <div className="modal">
            <h2>Import Workspace JSON</h2>
            <textarea value={importValue} onChange={(e) => setImportValue(e.target.value)} />
            <div className="modal-actions">
              <button type="button" onClick={() => setImportOpen(false)}>Cancel</button>
              <button type="button" onClick={importJson}>Import</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
