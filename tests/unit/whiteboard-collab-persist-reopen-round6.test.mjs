// Round-6 cold quadrants adjacent to whiteboard-collab-persist-teardown-round5:
// flush ordering across an interleaved save/close/reopen. Rounds 4 and 5 pinned
// the in-flight continuations within one board's lifetime and never reopened the
// board. openWhiteboard() now starts a new board generation with a clean
// `dirty` flag, and persistSnapshot() captures that generation and only commits
// while it still matches, so a flush started before the close is rejected by
// the reopened board:
//
//   - a pre-close flush resolving after the reopen cannot assign the OLD
//     board's payload to the NEW artifact or clear its dirty flag;
//   - an out-of-order completion cannot let the older pre-close flush overwrite
//     the reopened board's newer payload;
//   - the reopen starts clean instead of inheriting `dirty` from the unsettled
//     close flush, so no unedited upload happens.
//
// Scalar assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';

const { createCollab } = await import('../../src/js/whiteboard/collab.js');
const { createOpenClose } = await import('../../src/js/whiteboard/open-close.js');

function deferred() {
  let resolve;
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
}

function setWindow(value) {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    enumerable: true,
    value,
  });
}

function restoreWindow() {
  delete globalThis.window;
}

// The real open/close module owns the reopen reset, and the real collab flush
// owns the post-await continuation, so both are wired to the same state. The
// modal is absent: openWhiteboard() has already reset the state when it bails
// on the missing modal, which is exactly the reopen path under test.
function makeBoard(boards) {
  const state = {
    artifactId: null,
    artifact: null,
    closed: true,
    readOnly: false,
    dirty: false,
    color: '#fff',
    lastCursorSent: 0,
    peers: new Map(),
    participants: new Map(),
    strokes: [],
    shapes: [],
    textElements: [],
    connectors: [],
    frames: [],
    images: [],
    groups: [],
    notes: [],
  };
  const uploads = [];
  let serializes = 0;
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
    serializeBoard: () => boards[serializes++],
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
  const noop = () => {};
  const openClose = createOpenClose({
    MODAL_ID: 'wb',
    state,
    TOOLS: {},
    $: () => null,
    canEdit: () => true,
    ensureModal: noop,
    beginStroke: noop,
    resizeCanvasToDisplay: noop,
    ensureStageResizeObserver: noop,
    stopStageResizeObserver: noop,
    loadBoardFromPayload: noop,
    renderCursors: noop,
    updateUndoButtons: noop,
    updateToolButtons: noop,
    startSnapshotTimer: noop,
    startCursorReaper: noop,
    announcePresence: noop,
    leavePresence: noop,
    closeTemplates: noop,
    onKeydown: noop,
    onKeyup: noop,
    persistSnapshot: collab.persistSnapshot,
  });
  setWindow({
    PlexiAPI: {
      updateArtifact: (artifactId, body) => {
        const pending = deferred();
        uploads.push({ artifactId, body, pending });
        return pending.promise;
      },
    },
  });
  return { state, collab, openClose, uploads };
}

function openBoard(openClose, id, from) {
  openClose.openWhiteboard({ id, artifact_type: 'whiteboard', payload: { from } }, {});
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('a pre-close flush resolving after a reopen cannot write the old payload into the new artifact or clear its dirty flag', async () => {
  const { state, collab, openClose, uploads } = makeBoard(['BOARD-A-close']);
  try {
    openBoard(openClose, 7, 'A');
    state.dirty = true;
    openClose.closeWhiteboard();
    assert.equal(uploads.length, 1, 'the close flush reached the upload before the teardown');
    assert.equal(uploads[0].artifactId, 7, 'the flush uploads under the pre-close artifactId');
    assert.equal(uploads[0].body.payload.board, 'BOARD-A-close', 'the payload was built from the pre-close board');
    openBoard(openClose, 9, 'B');
    assert.equal(state.artifactId, 9, 'the board is reopened under a new artifactId');
    assert.equal(state.closed, false, 'the reopened board is live again');
    assert.equal(state.dirty, false, 'the reopen starts clean instead of inheriting the unsettled flag');
    state.dirty = true; // the user edits the reopened board
    uploads[0].pending.resolve({});
    await settle();
    assert.equal(state.artifact.id, 9, 'the reopened artifact object itself is kept');
    assert.equal(state.artifact.payload.from, 'B', 'the old board payload is rejected');
    assert.equal(state.artifact.payload.board, undefined, 'no stale write after the reopen');
    assert.equal(state.dirty, true, 'the stale continuation cannot clear the reopened edit flag');
  } finally {
    restoreWindow();
  }
});

test('an out-of-order completion cannot let the pre-close flushes overwrite the reopened board payload that already saved', async () => {
  const { state, collab, openClose, uploads } = makeBoard([
    'BOARD-A-autosave',
    'BOARD-A-close',
    'BOARD-B',
  ]);
  try {
    openBoard(openClose, 7, 'A');
    state.dirty = true;
    const autosave = collab.persistSnapshot();
    openClose.closeWhiteboard();
    assert.equal(uploads.length, 2, 'the close flush re-enters while dirty is still set');
    openBoard(openClose, 9, 'B');
    state.dirty = true; // the user edits the reopened board
    const flushB = collab.persistSnapshot();
    assert.equal(uploads.length, 3, 'the reopened board uploads its own payload');
    assert.equal(uploads[2].artifactId, 9, 'the newer upload uses the reopened artifactId');
    assert.equal(uploads[2].body.payload.board, 'BOARD-B', 'the newer upload carries the reopened board');

    uploads[2].pending.resolve({});
    await assert.doesNotReject(() => flushB);
    assert.equal(state.artifact.payload.board, 'BOARD-B', 'the reopened board payload landed first');

    uploads[0].pending.resolve({});
    await assert.doesNotReject(() => autosave);
    assert.equal(state.artifact.payload.board, 'BOARD-B', 'the older autosave is rejected');

    uploads[1].pending.resolve({});
    await settle();
    assert.equal(state.artifact.payload.board, 'BOARD-B', 'the older close flush is rejected too');
    assert.equal(state.dirty, false, 'the landed reopened save keeps dirty cleared');
    assert.equal(state.artifactId, 9, 'no stale flush changes the reopened artifactId');
    assert.equal(state.artifact.id, 9, 'no stale flush swaps the reopened artifact back');
  } finally {
    restoreWindow();
  }
});

test('a reopen starts clean, so the reopened board does not upload before an edit', async () => {
  const { state, collab, openClose, uploads } = makeBoard(['BOARD-A-close', 'BOARD-B']);
  try {
    openBoard(openClose, 7, 'A');
    state.dirty = true;
    openClose.closeWhiteboard();
    assert.equal(uploads.length, 1, 'the close flush is in flight when the board is torn down');
    openBoard(openClose, 9, 'B');
    assert.equal(state.dirty, false, 'the reopen does not inherit the unsettled dirty flag');
    // No edit follows the reopen: there is nothing for a flush to upload.
    const uneditedFlush = collab.persistSnapshot();
    assert.equal(uploads.length, 1, 'the reopened board does not upload without an edit');
    await assert.doesNotReject(() => uneditedFlush);
    state.dirty = true; // the user edits the reopened board
    const editedFlush = collab.persistSnapshot();
    assert.equal(uploads.length, 2, 'the edited reopened board uploads');
    assert.equal(uploads[1].artifactId, 9, 'under the reopened artifactId');
    assert.equal(uploads[1].body.payload.board, 'BOARD-B', 'carrying the reopened board, not the stale one');
    assert.equal(uploads[1].body.payload.from, 'B', 'and the reopened payload fields');
    uploads[1].pending.resolve({});
    await assert.doesNotReject(() => editedFlush);
    assert.equal(state.dirty, false, 'the landed reopened upload clears dirty');
    uploads[0].pending.resolve({});
    await settle();
    assert.equal(state.artifact.payload.board, 'BOARD-B', 'the stale close flush is rejected');
    assert.equal(state.dirty, false, 'and cannot resurrect dirty');
  } finally {
    restoreWindow();
  }
});
