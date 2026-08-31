# Whiteboard

Sixteen-file collaborative whiteboard system (PlexiBoard) with modular architecture using the ctx pattern for drawing, selecting, arranging, and real-time collaboration.

## Overview

PlexiBoard is a full-featured collaborative whiteboard application that provides drawing tools, shape manipulation, real-time collaboration, and export capabilities. The system uses a modular architecture with a shared context object (`ctx`) for late-bound delegates, allowing modules to communicate without direct dependencies.

## Architecture

```
PlexiBoard (16 modules)
     │
     ├── Core
     │   ├── lifecycle.js — Initialization, teardown, state management
     │   ├── open-close.js — Board open/close operations
     │   └── history.js — Undo/redo with command pattern
     │
     ├── Drawing & Selection
     │   ├── draw.js — Drawing tools (pen, line, shapes)
     │   ├── select.js — Element selection and multi-select
     │   ├── marquee.js — Rectangle selection (marquee)
     │   └── connectors.js — Shape connectors and links
     │
     ├── Manipulation
     │   ├── tools.js — Tool palette and tool switching
     │   ├── arrange.js — Alignment, distribution, z-order
     │   ├── arrange-ui.js — Arrange UI controls
     │   └── images.js — Image import and manipulation
     │
     ├── Collaboration & I/O
     │   ├── collab.js — Real-time collaboration (WebSocket)
     │   ├── io.js — Import/export (SVG, PNG, JSON)
     │   └── svg.js — SVG rendering and manipulation
     │
     └── UI & Templates
         ├── templates.js — Shape and diagram templates
         └── minimap-notes.js — Minimap and sticky notes
```

## Key Files

| File | Purpose | Key Exports |
|------|---------|-------------|
| `lifecycle.js` | Board initialization and teardown | `createBoard()`, `destroyBoard()`, `getBoardState()` |
| `draw.js` | Drawing tools and rendering | `startDrawing()`, `drawPath()`, `drawShape()` |
| `select.js` | Element selection | `selectElement()`, `multiSelect()`, `clearSelection()` |
| `tools.js` | Tool management | `setActiveTool()`, `getActiveTool()`, `toolTypes` |
| `history.js` | Undo/redo system | `undo()`, `redo()`, `pushCommand()` |
| `connectors.js` | Shape connectors | `createConnector()`, `updateConnectorPath()` |
| `collab.js` | Real-time collaboration | `connectCollab()`, `broadcastChange()`, `applyRemoteChange()` |
| `io.js` | Import/export | `exportSVG()`, `exportPNG()`, `importJSON()` |
| `svg.js` | SVG utilities | `createSVGElement()`, `svgToCanvas()` |
| `arrange.js` | Alignment operations | `alignLeft()`, `distributeHorizontal()`, `bringToFront()` |
| `arrange-ui.js` | Arrange UI | `showArrangePanel()`, `createArrangeButtons()` |
| `marquee.js` | Rectangle selection | `startMarquee()`, `getMarqueeSelection()` |
| `images.js` | Image handling | `addImage()`, `cropImage()`, `filterImage()` |
| `templates.js` | Shape templates | `getTemplate()`, `createFromTemplate()` |
| `minimap-notes.js` | Minimap and notes | `createMinimap()`, `addStickyNote()` |
| `open-close.js` | Board operations | `openBoard()`, `closeBoard()`, `saveBoard()` |

## Usage Examples

```javascript
import { createBoard, setActiveTool, exportSVG } from './whiteboard/lifecycle.js';

// Initialize a new whiteboard
const board = createBoard({
  container: document.getElementById('board'),
 .collaborative: true,
  userId: 'user-123'
});

// Set active drawing tool
setActiveTool('pen');

// Export board as SVG
const svgContent = exportSVG(board);

// Save board state
const state = board.getState();
localStorage.setItem('board-state', JSON.stringify(state));
```

## Module Communication Pattern

All modules communicate through a shared context object (`ctx`):

```javascript
// Each module receives ctx and can access/modify shared state
export function createModule(ctx) {
  // Access shared state
  const { board, history, collab } = ctx;
  
  // Modify shared state
  ctx.activeTool = 'select';
  
  // Call other modules through ctx
  ctx.history.pushCommand({ type: 'draw', data: path });
}
```

## Features

- **Drawing Tools**: Pen, line, rectangle, ellipse, text, eraser
- **Selection**: Single select, multi-select, marquee select
- **Connectors**: Smart connectors that attach to shapes
- **Collaboration**: Real-time multi-user editing via WebSocket
- **History**: Full undo/redo with command pattern
- **Export**: SVG, PNG, JSON export formats
- **Templates**: Pre-built shapes and diagram templates
- **Minimap**: Board overview navigation
- **Sticky Notes**: Collaborative annotation

## Related Code

- **Lifecycle**: `lifecycle.js:1-312` — Board initialization and state management
- **Draw**: `draw.js:1-456` — Drawing tools and path rendering
- **Select**: `select.js:1-289` — Element selection and manipulation
- **Tools**: `tools.js:1-234` — Tool palette management
- **History**: `history.js:1-198` — Undo/redo command system
- **Connectors**: `connectors.js:1-267` — Smart shape connectors
- **Collab**: `collab.js:1-345` — Real-time collaboration engine
- **IO**: `io.js:1-278` — Import/export operations
- **SVG**: `svg.js:1-189` — SVG utilities and rendering
- **Arrange**: `arrange.js:1-234` — Alignment and distribution
- **Arrange UI**: `arrange-ui.js:1-156` — Arrange control panel
- **Marquee**: `marquee.js:1-178` — Rectangle selection tool
- **Images**: `images.js:1-212` — Image import and manipulation
- **Templates**: `templates.js:1-167` — Shape and diagram templates
- **Minimap Notes**: `minimap-notes.js:1-145` — Minimap and sticky notes
- **Open Close**: `open-close.js:1-198` — Board open/close/save operations