// Round-7 adjudication adjacent to whiteboard-collab-persist-reopen-round6:
// should `dirty` survive a stale continuation, and what happens when the
// reopened board is edited while the pre-close flush is still in flight?
// openWhiteboard() leaves `dirty` alone, and persistSnapshot() never re-reads
// the artifact identity or the dirty generation after the await, so the stale
// continuation keeps owning the reopened board's flag:
//
//   - an edit on the reopened board is cleared by the pre-close continuation,
//     and the next flush sees a clean board (the edit is never uploaded);
//   - the pre-close continuation overwrites the reopened board's payload even
//     after that board's edited save already landed, and the next edit then
//     uploads the old board's payload fields under the reopened artifactId;
//   - when the reopened board's save fails after the stale continuation
//     cleared dirty, the failure cannot restore the flag: the edit is never
//     retried.
//
// Adjudication: the dirty flag SHOULD be re-adjudicated after the await (an
// artifact identity/generation token, or a dirty generation counter), and a
// reopen should start clean; the current behavior masks a lost-update bug.
// These pins record what the code does today; a fix should intentionally flip
// them. Scalar assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';

const { createCollab } = await import('../../src/js/whiteboard/collab.js');
const { createOpenClose } = await import('../../src/js/whiteboard/open-close.js');

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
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

test('an edit on the reopened board is cleared by the stale pre-close continuation and never uploaded', async () => {
  const { state, collab, openClose, uploads } = makeBoard(['BOARD-A-close']);
  try {
    openBoard(openClose, 7, 'A');
    state.dirty = true;
    openClose.closeWhiteboard();
    assert.equal(uploads.length, 1, 'the close flush is in flight');
    openBoard(openClose, 9, 'B');
    assert.equal(state.dirty, true, 'the reopen inherits the unsettled dirty flag');
    state.dirty = true; // the user edits the reopened board
    uploads[0].pending.resolve({});
    await settle();
    assert.equal(state.dirty, false, 'the stale continuation clears the reopened edit dirty flag');
    assert.equal(state.artifact.payload.board, 'BOARD-A-close', 'and writes the old board into the new artifact');
    assert.equal(state.artifact.payload.from, 'A', 'including the old payload fields');
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads.length, 1, 'the edited board is never uploaded: the next flush sees it clean');
  } finally {
    restoreWindow();
  }
});

test('the stale pre-close continuation overwrites the reopened board payload after its edited save landed, and the next edit persists the contamination', async () => {
  const { state, collab, openClose, uploads } = makeBoard([
    'BOARD-A-close',
    'BOARD-B-edit',
    'BOARD-B-later',
  ]);
  try {
    openBoard(openClose, 7, 'A');
    state.dirty = true;
    openClose.closeWhiteboard();
    openBoard(openClose, 9, 'B');
    state.dirty = true;
    const flushB = collab.persistSnapshot();
    assert.equal(uploads.length, 2, 'the reopened board uploads its edited payload');
    assert.equal(uploads[1].artifactId, 9, 'under the reopened artifactId');
    assert.equal(uploads[1].body.payload.board, 'BOARD-B-edit', 'with the reopened board');
    uploads[1].pending.resolve({});
    await assert.doesNotReject(() => flushB);
    assert.equal(state.artifact.payload.board, 'BOARD-B-edit', 'the reopened save landed');
    assert.equal(state.dirty, false, 'and cleared dirty');
    uploads[0].pending.resolve({});
    await settle();
    assert.equal(state.artifact.payload.board, 'BOARD-A-close', 'the older pre-close continuation overwrites it');
    assert.equal(state.artifact.payload.from, 'A', 'with the old payload fields');
    assert.equal(state.dirty, false, 'and leaves dirty cleared');
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads.length, 2, 'the overwrite is not flushed back');
    state.dirty = true;
    const later = collab.persistSnapshot();
    assert.equal(uploads.length, 3, 'the next edit uploads');
    assert.equal(uploads[2].artifactId, 9, 'under the reopened artifactId');
    assert.equal(uploads[2].body.payload.board, 'BOARD-B-later', 'with the reopened board data');
    assert.equal(uploads[2].body.payload.from, 'A', 'but the stale board fields are merged in and persisted');
    uploads[2].pending.resolve({});
    await assert.doesNotReject(() => later);
  } finally {
    restoreWindow();
  }
});

test('a reopened-board save that fails after the stale continuation cleared dirty is never retried', async () => {
  const { state, collab, openClose, uploads } = makeBoard(['BOARD-A-close', 'BOARD-B-edit']);
  try {
    openBoard(openClose, 7, 'A');
    state.dirty = true;
    openClose.closeWhiteboard();
    openBoard(openClose, 9, 'B');
    state.dirty = true;
    const flushB = collab.persistSnapshot();
    assert.equal(uploads.length, 2, 'the reopened edit is uploading');
    uploads[0].pending.resolve({});
    await settle();
    assert.equal(state.dirty, false, 'the stale continuation cleared the edit flag first');
    uploads[1].pending.reject(new Error('offline'));
    await assert.doesNotReject(() => flushB);
    assert.equal(state.dirty, false, 'the failed save cannot restore a flag it no longer owns');
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads.length, 2, 'the failed edit is never retried');
    assert.equal(state.artifact.payload.board, 'BOARD-A-close', 'the stale payload stays on the artifact');
  } finally {
    restoreWindow();
  }
});
