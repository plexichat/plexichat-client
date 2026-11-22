// Remote whiteboard ops arrive over the WebSocket and are untrusted. They must
// obey the same bounds as an imported .plexiboard file: a peer must not be able
// to flood a board with unbounded elements/points, inject non-finite
// coordinates, or smuggle oversized text/colours into board state.

import test from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

const win = new Window({ url: "https://plexichat.example" });
globalThis.window = win;
globalThis.document = win.document;

const {
  sanitizeRemoteStroke,
  sanitizeRemoteShape,
  sanitizeRemoteText,
  sanitizeRemoteTemplate,
  sanitizeRemoteNote,
  MAX_STROKE_POINTS,
  MAX_TEXT_LENGTH,
  MAX_COORD,
  MAX_DIM,
  MAX_REMOTE_BATCH,
  REMOTE_LIMITS,
  MAX_REMOTE_COLLABORATORS,
  MAX_COLLAB_NAME_LENGTH,
  sanitizeRemoteCollaborator,
  safeCollaboratorId,
} = await import("../../src/js/whiteboard/remote.js");
const { createCollab } = await import("../../src/js/whiteboard/collab.js");
const { createTemplatesUi } = await import("../../src/js/whiteboard/templates.js");
const { createMinimapNotes } = await import("../../src/js/whiteboard/minimap-notes.js");

function freshState() {
  return {
    artifactId: "a1", closed: false, readOnly: false,
    strokes: [], shapes: [], textElements: [], connectors: [], frames: [], images: [],
    notes: [], groups: [], peers: new Map(), participants: new Map(),
    view: { zoom: 1, panX: 0, panY: 0 },
  };
}

function makeCollab(state) {
  const drawn = [];
  const ctx = {
    MODAL_ID: "wb", SNAPSHOT_INTERVAL_MS: 10000, CURSOR_THROTTLE_MS: 50,
    MAX_CURSORS_AGE_MS: 8000, state,
    $: () => null,
    currentUserId: () => "me", currentUserName: () => "Me", colorForPeer: () => "#fff",
    applySnapshotDataUrl() {}, serializeBoard() {}, loadBoardFromPayload() {}, applyView() {},
    shapeById: (id) => state.shapes.find((s) => s.id === id) || null,
    drawRemoteStroke: (s) => drawn.push(s),
    replayStrokes() {}, renderCursors() {}, renderParticipants() {},
    applyRemoteImage() {}, applyRemoteNote() {}, applyRemoteTemplate() {},
  };
  return { collab: createCollab(ctx), drawn };
}

// ---- Pure sanitizers -----------------------------------------------------

test("remote stroke caps points, drops non-finite points and clamps coordinates", () => {
  const many = Array.from({ length: MAX_STROKE_POINTS + 500 }, (_, i) => ({ x: i, y: i }));
  const stroke = sanitizeRemoteStroke({ points: many, color: "#ffffff", width: 500 }, "peer");
  assert.equal(stroke.points.length, MAX_STROKE_POINTS);
  assert.equal(stroke.width, 20);
  assert.equal(stroke.color, "#ffffff");
  assert.equal(stroke.actor_id, "peer");

  const mixed = sanitizeRemoteStroke({
    points: [{ x: 1, y: 2 }, { x: "oops", y: 3 }, { x: Infinity, y: 4 }, { x: 5e9, y: -5e9 }],
    color: "<script>alert(1)</script>",
  });
  assert.equal(mixed.points.length, 2, "non-finite points are removed");
  assert.equal(mixed.points[1].x, MAX_COORD);
  assert.equal(mixed.points[1].y, -MAX_COORD);
  assert.equal(mixed.color, "#b78bff", "script-ish colour falls back to the default");
  assert.equal(sanitizeRemoteStroke({ points: [] }), null, "an empty stroke is rejected");
  assert.equal(sanitizeRemoteStroke({ points: [{ x: 1, y: 1 }] }).points.length, 1);
});

test("remote shapes/text reject malformed objects and bound their fields", () => {
  assert.equal(sanitizeRemoteShape({ x: 1, y: 2 }), null, "id is required");
  const shape = sanitizeRemoteShape({
    id: "s1", type: "<img onerror=1>", x: "oops", y: NaN,
    w: 1e9, h: -5, color: "javascript:alert(1)", fill: "<svg>",
  });
  assert.equal(shape.type, "rect");
  assert.equal(shape.x, 0);
  assert.equal(shape.y, 0);
  assert.equal(shape.w, MAX_DIM);
  assert.equal(shape.h, 0);
  assert.equal(shape.color, "#e6e6e6");
  assert.equal(shape.fill, "transparent");

  const t = sanitizeRemoteText({ id: "t1", text: "A".repeat(MAX_TEXT_LENGTH + 100), size: 9999, color: "#fff" });
  assert.equal(t.text.length, MAX_TEXT_LENGTH);
  assert.equal(t.size, 200);
  assert.equal(t.color, "#fff");
});

test("remote template truncates element arrays and drops invalid entries", () => {
  const shapes = Array.from({ length: MAX_REMOTE_BATCH + 100 }, (_, i) => ({ id: "s" + i, color: "#fff" }));
  shapes.push({ nope: true }); // no id -> dropped
  const clean = sanitizeRemoteTemplate({ shapes, text_elements: [{ text: "hi" }] });
  assert.equal(clean.shapes.length, MAX_REMOTE_BATCH);
  assert.equal(clean.text_elements.length, 0, "text element without an id is dropped");
});

// ---- Wired op handlers ---------------------------------------------------

test("handleRemoteOp: a peer cannot flood strokes or push an unbounded points array", () => {
  const state = freshState();
  const { collab, drawn } = makeCollab(state);
  const points = Array.from({ length: MAX_STROKE_POINTS + 1000 }, (_, i) => ({ x: i, y: i }));

  collab.handleRemoteOp("a1", "peer", { op_type: "stroke", points, color: "#fff", width: 3 });
  assert.equal(state.strokes.length, 1);
  assert.equal(state.strokes[0].points.length, MAX_STROKE_POINTS);
  assert.equal(drawn.length, 1, "the sanitized stroke is still rendered transiently");

  // Non-finite / empty strokes never enter state.
  collab.handleRemoteOp("a1", "peer", { op_type: "stroke", points: [{ x: "x", y: 1 }] });
  assert.equal(state.strokes.length, 1);

  // Persisted strokes are capped at the import-parity limit.
  state.strokes = Array.from({ length: REMOTE_LIMITS.strokes }, () => ({ points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }));
  collab.handleRemoteOp("a1", "peer", { op_type: "stroke", points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] });
  assert.equal(state.strokes.length, REMOTE_LIMITS.strokes, "no more strokes are accumulated past the cap");
  assert.equal(drawn.length, 2);
});

test("shape_update ops are sanitized before entering state", () => {
  const state = freshState();
  const { collab } = makeCollab(state);
  collab.handleRemoteOp("a1", "peer", {
    op_type: "shape_update",
    shape: { id: "s1", x: "bad", y: Infinity, color: "javascript:alert(1)", type: "evil" },
  });
  assert.equal(state.shapes.length, 1);
  assert.deepEqual(state.shapes[0], sanitizeRemoteShape(state.shapes[0]));

  // A hostile update to an existing shape cannot overwrite it with raw data.
  collab.handleRemoteOp("a1", "peer", {
    op_type: "shape_update",
    shape: { id: "s1", color: "<script>", w: 1e12 },
  });
  assert.equal(state.shapes[0].color, "#e6e6e6");
  assert.equal(state.shapes[0].w, MAX_DIM);
});

test("remote template and note ops cannot flood or oversize a board", () => {
  const tplState = freshState();
  const templates = createTemplatesUi({
    state: tplState, replayStrokes() {}, MODAL_ID: "wb", $: () => null,
    currentUserId: () => "me", persistSnapshot() {},
  });
  const bulk = Array.from({ length: MAX_REMOTE_BATCH + 50 }, (_, i) => ({ id: "s" + i, color: "#fff" }));
  templates.applyRemoteTemplate({ shapes: bulk, text_elements: [] });
  assert.equal(tplState.shapes.length, MAX_REMOTE_BATCH);

  const noteState = freshState();
  const notes = createMinimapNotes({
    state: noteState, replayStrokes() {}, MODAL_ID: "wb", $: () => null,
    currentUserId: () => "me", currentUserName: () => "Me", redraw() {},
    shapeBounds() {}, textBounds() {}, persistSnapshot() {}, broadcastOp() {},
    nextTemplateId: (p) => p + "-1", allSelectables() {},
  });
  notes.applyRemoteNote({ note: { id: "n1", text: "A".repeat(MAX_TEXT_LENGTH + 50), color: "<img>", author: "X".repeat(200) } });
  assert.equal(noteState.notes.length, 1);
  assert.equal(noteState.notes[0].text.length, MAX_TEXT_LENGTH);
  assert.equal(noteState.notes[0].author.length, 80);
  assert.equal(noteState.notes[0].color, "#ffd166");

  noteState.notes = Array.from({ length: REMOTE_LIMITS.notes }, (_, i) => ({ id: "n" + i }));
  notes.applyRemoteNote({ note: { id: "n2", text: "hi" } });
  assert.equal(noteState.notes.length, REMOTE_LIMITS.notes, "note count stays within the cap");
});

// ---- Live cursor / presence collaborators --------------------------------

test("remote collaborator sanitizer bounds ids, names, coordinates and colours", () => {
  const clean = sanitizeRemoteCollaborator(
    {
      actor_id: "peer-1",
      x: 5e12, y: NaN,
      name: "A".repeat(MAX_COLLAB_NAME_LENGTH + 500),
      color: "url(https://attacker.example/track.gif)",
    },
    "fallback",
    "#abcdef",
  );
  assert.equal(clean.id, "peer-1");
  assert.equal(clean.x, MAX_COORD, "coordinates are clamped");
  assert.equal(clean.y, 0, "non-finite coordinates fall back to zero");
  assert.equal(clean.name.length, MAX_COLLAB_NAME_LENGTH);
  assert.match(clean.color, /^#[0-9a-f]{6}$/, "CSS-ish colour sinks only receive safe colours");

  assert.equal(sanitizeRemoteCollaborator({ actor_id: {} }, "fallback", "#fff"), null,
    "structured ids cannot become map keys");
  assert.equal(sanitizeRemoteCollaborator({ actor_id: "p" }, "fallback", "url(javascript:alert(1))").color,
    "#b78bff", "an unsafe local fallback is filtered too");
  assert.equal(safeCollaboratorId("x".repeat(200)), null, "oversized ids are rejected");
  assert.equal(safeCollaboratorId(42), "42");
});

test("cursor and presence floods cannot grow collaborator maps or inject CSS", () => {
  const state = freshState();
  const participantHost = win.document.createElement("span");
  const { collab } = makeCollab(state);
  // Re-wire the participant sink so the rendered CSS value can be asserted.
  const hostCollab = createCollab({
    MODAL_ID: "wb", SNAPSHOT_INTERVAL_MS: 10000, CURSOR_THROTTLE_MS: 50,
    MAX_CURSORS_AGE_MS: 8000, state,
    $: () => participantHost,
    currentUserId: () => "me", currentUserName: () => "Me", colorForPeer: () => "#aabbcc",
    applySnapshotDataUrl() {}, serializeBoard() {}, loadBoardFromPayload() {}, applyView() {},
    shapeById: () => null, drawRemoteStroke() {}, replayStrokes() {},
    applyRemoteImage() {}, applyRemoteNote() {}, applyRemoteTemplate() {},
  });

  const hostile = {
    x: Infinity, y: -1e9,
    name: "A".repeat(10000),
    color: "url(https://attacker.example/track.gif)",
  };
  // The plain collab has a null `$`, so the flood is cheap; entries that age
  // out mid-loop are legitimately reaped, hence `<=` rather than equality.
  for (let i = 0; i < MAX_REMOTE_COLLABORATORS + 50; i += 1) {
    collab.handleRemoteOp("a1", "peer", { op_type: "cursor", actor_id: "c" + i, ...hostile });
    collab.handleRemoteOp("a1", "peer", { op_type: "presence", actor_id: "p" + i, ...hostile });
  }
  assert.ok(state.peers.size > 0 && state.peers.size <= MAX_REMOTE_COLLABORATORS,
    "cursor map is bounded");
  assert.ok(state.participants.size > 0 && state.participants.size <= MAX_REMOTE_COLLABORATORS,
    "participant map is bounded");
  for (const peer of state.peers.values()) {
    assert.ok(Number.isFinite(peer.x) && Number.isFinite(peer.y));
    assert.equal(peer.name.length, MAX_COLLAB_NAME_LENGTH);
  }

  // Update an existing participant so the render path is exercised at the cap.
  const existingId = state.participants.keys().next().value;
  hostCollab.handleRemoteOp("a1", "peer", {
    op_type: "presence", actor_id: existingId, ...hostile,
  });
  const dot = participantHost.querySelector(".whiteboard-participant-dot");
  assert.ok(dot, "participant chips still render at the cap");
  assert.ok(!dot.style.background.includes("attacker"), "no remote url() reaches the CSS sink");
  assert.equal(dot.style.background, "#aabbcc");

  // Invalid ids never enter either map, and a leave cannot delete an arbitrary key.
  const before = state.participants.size;
  collab.handleRemoteOp("a1", "peer", { op_type: "presence", actor_id: {} });
  hostCollab.handleRemoteOp("a1", "peer", { op_type: "presence_leave", actor_id: {} });
  assert.equal(state.participants.size, before);
  hostCollab.handleRemoteOp("a1", "peer", { op_type: "presence_leave", actor_id: existingId });
  assert.equal(state.participants.size, before - 1, "a valid leave still removes its entry");
});
