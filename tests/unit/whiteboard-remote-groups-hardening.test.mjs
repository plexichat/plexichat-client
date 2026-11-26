// Remote whiteboard `groups` ops arrive over the WebSocket and are untrusted,
// just like strokes/shapes/frames. They were the one element collection applied
// with a bare .slice(): a peer could ship 500 groups each carrying a huge
// childIds array (memory/CPU DoS on every viewer and in every snapshot), a
// non-array childIds that throws in delete/marquee handlers, or unbounded ids.
// These tests pin the sanitization applied at the op boundary.

import test from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

const win = new Window({ url: "https://plexichat.example" });
globalThis.window = win;
globalThis.document = win.document;

const {
  sanitizeRemoteGroup,
  MAX_REMOTE_GROUPS,
  MAX_REMOTE_BATCH,
  MAX_ID_LENGTH,
} = await import("../../src/js/whiteboard/remote.js");
const { createCollab } = await import("../../src/js/whiteboard/collab.js");

function freshState() {
  return {
    artifactId: "a1", closed: false, readOnly: false,
    strokes: [], shapes: [], textElements: [], connectors: [], frames: [], images: [],
    notes: [], groups: [], peers: new Map(), participants: new Map(),
    view: { zoom: 1, panX: 0, panY: 0 },
  };
}

function makeCollab(state) {
  let replays = 0;
  const ctx = {
    MODAL_ID: "wb", SNAPSHOT_INTERVAL_MS: 10000, CURSOR_THROTTLE_MS: 50,
    MAX_CURSORS_AGE_MS: 8000, state,
    $: () => null,
    currentUserId: () => "me", currentUserName: () => "Me", colorForPeer: () => "#fff",
    applySnapshotDataUrl() {}, serializeBoard() {}, loadBoardFromPayload() {}, applyView() {},
    shapeById: (id) => state.shapes.find((s) => s.id === id) || null,
    drawRemoteStroke() {}, renderCursors() {}, renderParticipants() {},
    applyRemoteImage() {}, applyRemoteNote() {}, applyRemoteTemplate() {},
    replayStrokes() { replays++; },
  };
  return { collab: createCollab(ctx), get replays() { return replays; } };
}

// ---- Pure sanitizer ------------------------------------------------------

test("sanitizeRemoteGroup bounds childIds and normalizes each id", () => {
  const huge = Array.from({ length: MAX_REMOTE_BATCH + 100 }, (_, i) => "c" + i);
  huge.push({ toString() { return "x".repeat(MAX_ID_LENGTH + 50); } });
  const clean = sanitizeRemoteGroup({ id: "grp-1", childIds: huge });
  assert.equal(clean.id, "grp-1");
  assert.equal(clean.childIds.length, MAX_REMOTE_BATCH, "childIds array is capped");
  assert.ok(clean.childIds.every((id) => id.length <= MAX_ID_LENGTH), "each child id is capped");
});

test("sanitizeRemoteGroup rejects malformed groups and non-array childIds", () => {
  assert.equal(sanitizeRemoteGroup(null), null);
  assert.equal(sanitizeRemoteGroup([]), null, "arrays are not group records");
  assert.equal(sanitizeRemoteGroup({ childIds: [] }), null, "id is required");
  assert.equal(sanitizeRemoteGroup({ id: { evil: true }, childIds: [] }), null, "id must be scalar");

  const noChildren = sanitizeRemoteGroup({ id: "grp-2", childIds: "not-an-array" });
  assert.deepEqual(noChildren, { id: "grp-2", childIds: [] }, "non-array childIds become []");
});

// ---- Wired op handler ----------------------------------------------------

test("handleRemoteOp groups: caps group count and sanitizes every record", () => {
  const state = freshState();
  const { collab } = makeCollab(state);
  const groups = Array.from({ length: MAX_REMOTE_GROUPS + 50 }, (_, i) => ({
    id: "grp-" + i,
    childIds: i === 0 ? "bogus" : ["s" + i],
  }));
  // An unsanitizable entry must be dropped, not stored.
  groups.push({ noId: true });

  collab.handleRemoteOp("a1", "peer", { op_type: "groups", groups });
  assert.equal(state.groups.length, MAX_REMOTE_GROUPS, "group count is capped");
  assert.ok(state.groups.every((g) => Array.isArray(g.childIds)), "every stored group has an array childIds");
  assert.deepEqual(state.groups[0].childIds, [], "a string childIds is normalized to []");
  assert.ok(!state.groups.some((g) => g.noId), "malformed groups are dropped");
});

test("handleRemoteOp groups: a huge single childIds array cannot bloat state", () => {
  const state = freshState();
  const { collab } = makeCollab(state);
  collab.handleRemoteOp("a1", "peer", {
    op_type: "groups",
    groups: [{ id: "grp-1", childIds: Array.from({ length: MAX_REMOTE_BATCH * 5 }, (_, i) => i) }],
  });
  assert.equal(state.groups[0].childIds.length, MAX_REMOTE_BATCH);
});

test("applyRemoteDelete tolerates a malformed legacy group without throwing", () => {
  const state = freshState();
  const { collab } = makeCollab(state);
  state.groups = [
    { id: "good", childIds: ["s1"] },
    { id: "broken", childIds: null },
  ];
  assert.doesNotThrow(() => collab.handleRemoteOp("a1", "peer", { op_type: "delete", id: "s1" }));
  assert.equal(state.groups.length, 0,
    "the group holding the deleted id and the malformed group are both removed");
});
