# Infinite Canvas Workspace

Production-focused infinite canvas built with Next.js.  
Users can place, edit, connect, and serialize multiple visual node types on one workspace.

## Features

- Infinite pan + zoom canvas
- Viewport virtualization (offscreen nodes are not mounted)
- Connectable ports and curved edges between nodes
- Node types:
  - Diagram box node
  - Freehand drawing node
  - Figma embed node (iframe URL)
  - Custom widget node
- Fully serializable workspace state
- JSON export and import
- Local autosave

## Run

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Controls

- Drag empty space to pan
- Mouse wheel to zoom around pointer
- Drag nodes to move
- Drag from one node port to another to create an edge
- Select a drawing node and draw directly in its canvas

## Workspace JSON Shape

State is stored as:

```json
{
  "version": 1,
  "viewport": { "panX": 0, "panY": 0, "zoom": 1 },
  "nodes": [],
  "edges": []
}
```
