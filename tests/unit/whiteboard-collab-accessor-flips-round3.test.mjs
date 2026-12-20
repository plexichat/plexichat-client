// Round-3 cold quadrant after whiteboard-collab-accessor-flips-round2:
// persistSnapshot's pre-try guard is
//   state.readOnly || !state.artifactId || state.closed
// Round 2 pinned throwing getters for the artifactId (second) operand
// and for the separate dirty read. Still unpinned: a throwing getter
// on the first operand (readOnly) and on the third operand (closed).
// Both throws escape before the try, so persistSnapshot rejects with
// the thrown identity, never serializes, and never reads window.
// Scalar assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';

const { createCollab } = await import('../../src/js/whiteboard/collab.js');

function makeCollab(extra = {}) {
  const state = {
    artifactId: 7,
    artifact: { id: 7, payload: { keep: 1 } },
    closed: false,
    readOnly: false,
    dirty: true,
    color: '#fff',
    lastCursorSent: 0,
    peers: new Map(),
    participants: new Map(),
    textElements: [{ id: 't1' }],
    frames: [{ id: 'f1' }],
    connectors: [{ id: 'c1' }],
    ...extra.state,
  };
  const collab = createCollab({
    MODAL_ID: 'wb',
    SNAPSHOT_INTERVAL_MS: 1000,
    CURSOR_THROTTLE_MS: 16,
    MAX_CURSORS_AGE_MS: 60000,
    state,
    $: () => null,
    currentUserId: () => 'me',
    currentUserName: () => 'Me',
    colorForPeer: () => '#fff',
    serializeBoard: extra.serializeBoard || (() => JSON.stringify({ strokes: [] })),
    applyView() {},
    shapeById: (id) => ({ id }),
    drawRemoteStroke() {},
    replayStrokes() {},
    renderCursors() {},
    renderParticipants() {},
    applySnapshotDataUrl() {},
    loadBoardFromPayload() {},
    applyRemoteImage() {},
    applyRemoteNote() {},
    applyRemoteTemplate() {},
  });
  return { collab, state };
}

function installWindowGetter(get) {
  Object.defineProperty(globalThis, 'window', { configurable: true, get });
}

function restoreWindow(value = {}) {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    enumerable: true,
    value,
  });
}

test('persistSnapshot rejects when state.readOnly getter throws at the first guard operand', async () => {
  const boom = new Error('readOnly guard boom');
  let serializes = 0;
  const { collab, state } = makeCollab({
    serializeBoard: () => { serializes += 1; return '{}'; },
  });
  let readOnlyReads = 0;
  let artifactIdReads = 0;
  Object.defineProperty(state, 'readOnly', {
    configurable: true,
    get() {
      readOnlyReads += 1;
      throw boom;
    },
  });
  Object.defineProperty(state, 'artifactId', {
    configurable: true,
    get() {
      artifactIdReads += 1;
      return 7;
    },
  });
  let windowReads = 0;
  installWindowGetter(() => { windowReads += 1; return {}; });
  try {
    await assert.rejects(() => collab.persistSnapshot(), (err) => err === boom);
    assert.equal(readOnlyReads, 1, 'the throwing first-operand read is the only readOnly read');
    assert.equal(artifactIdReads, 0, 'the second operand is never reached after the throw');
    assert.equal(serializes, 0, 'the board is never serialized');
    assert.equal(windowReads, 0, 'zero window reads');
    assert.equal(state.dirty, true, 'dirty is untouched');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot rejects when state.closed getter throws at the third guard operand', async () => {
  const boom = new Error('closed guard boom');
  let serializes = 0;
  const { collab, state } = makeCollab({
    serializeBoard: () => { serializes += 1; return '{}'; },
  });
  let artifactIdReads = 0;
  let closedReads = 0;
  Object.defineProperty(state, 'artifactId', {
    configurable: true,
    get() {
      artifactIdReads += 1;
      return 7;
    },
  });
  Object.defineProperty(state, 'closed', {
    configurable: true,
    get() {
      closedReads += 1;
      throw boom;
    },
  });
  let windowReads = 0;
  installWindowGetter(() => { windowReads += 1; return {}; });
  try {
    await assert.rejects(() => collab.persistSnapshot(), (err) => err === boom);
    assert.equal(artifactIdReads, 1, 'the truthy second operand is read once before closed');
    assert.equal(closedReads, 1, 'the throwing third-operand read is the only closed read');
    assert.equal(serializes, 0, 'the board is never serialized');
    assert.equal(windowReads, 0, 'zero window reads');
    assert.equal(state.dirty, true, 'dirty is untouched');
  } finally {
    restoreWindow();
  }
});
