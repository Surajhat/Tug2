export type NodeType = "figma" | "drawing" | "box" | "widget" | "text";

export type PortSide = "left" | "right" | "top" | "bottom";

export type WorkspacePortRef = {
  nodeId: string;
  side: PortSide;
};

export type WorkspaceEdge = {
  id: string;
  from: WorkspacePortRef;
  to: WorkspacePortRef;
};

export type Point = {
  x: number;
  y: number;
};

export type DrawingStroke = {
  id: string;
  color: string;
  width: number;
  points: Point[];
};

export type FigmaNodeData  = { url: string };
export type DrawingNodeData = { strokes: DrawingStroke[] };
export type BoxNodeData     = { text: string };
export type WidgetNodeData  = { label: string; value: number };
export type TextNodeData    = { content: string; fontSize: number; color: string };

export type NodeDataMap = {
  figma:   FigmaNodeData;
  drawing: DrawingNodeData;
  box:     BoxNodeData;
  widget:  WidgetNodeData;
  text:    TextNodeData;
};

type WorkspaceNodeByType<T extends NodeType> = {
  id: string;
  type: T;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  data: NodeDataMap[T];
};

export type WorkspaceNode = { [K in NodeType]: WorkspaceNodeByType<K> }[NodeType];

export type WorkspaceViewport = { panX: number; panY: number; zoom: number };

export type WorkspaceSnapshot = {
  version: 1;
  viewport: WorkspaceViewport;
  nodes: WorkspaceNode[];
  edges: WorkspaceEdge[];
  canvasStrokes: DrawingStroke[];
};
