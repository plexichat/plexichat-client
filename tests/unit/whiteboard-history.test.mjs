import { test } from "node:test";
import assert from "node:assert/strict";
import { createHistoryUi } from "../../src/js/whiteboard/history.js";

/**
 * Build the history UI over a minimal state. `ctx` and `canvas` are null so
 * `replayStrokes` returns before touching the 2D context, and `$` returns null
 * so `updateUndoButtons` skips the DOM.
 */
function makeHistory(state) {
  return createHistoryUi({
    MODAL_ID: "wb",
    state,
    $: () => null,
    applyView: () => {},
    renderConnectors: () => {},
    renderFrames: () => {},
    persistSnapshot: () => {},
    isValidStrokeColor: () => true,
  });
}

test("undo/redo handle frames and connectors, not just strokes", () => {
  const stroke = { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] };
  const frame = { id: "fr1", x: 0, y: 0, w: 10, h: 10, childIds: [] };
  const connector = { id: "cn1", from: {}, to: {} };
  const state = {
    readOnly: false,
    ctx: null,
    canvas: null,
    strokes: [stroke],
    frames: [frame],
    connectors: [connector],
    undoStack: [stroke, { kind: "frame", id: "fr1" }, { kind: "connector", id: "cn1" }],
    redoStack: [],
  };
  const ui = makeHistory(state);

  // Each undo removes the entry from its own list -- the frame and connector
  // used to be left in place because only strokes were matched.
  ui.undo();
  assert.deepEqual(state.connectors, []);
  ui.undo();
  assert.deepEqual(state.frames, []);
  ui.undo();
  assert.deepEqual(state.strokes, []);

  // Redo restores them, in order, without ever putting a {kind} marker into
  // the stroke list (which `io.js` would then persist).
  ui.redo();
  assert.deepEqual(state.strokes, [stroke]);
  ui.redo();
  assert.deepEqual(state.frames, [frame]);
  ui.redo();
  assert.deepEqual(state.connectors, [connector]);
  assert.ok(
    state.strokes.every((entry) => Array.isArray(entry.points)),
    "a frame/connector marker leaked into state.strokes",
  );
});

test("undo/redo are no-ops on an empty stack", () => {
  const state = {
    readOnly: false,
    ctx: null,
    canvas: null,
    strokes: [],
    frames: [],
    connectors: [],
    undoStack: [],
    redoStack: [],
  };
  const ui = makeHistory(state);
  ui.undo();
  ui.redo();
  assert.deepEqual(state.strokes, []);
  assert.deepEqual(state.frames, []);
  assert.deepEqual(state.connectors, []);
});
