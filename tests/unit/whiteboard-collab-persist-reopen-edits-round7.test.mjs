// Round-7 adjudication adjacent to whiteboard-collab-persist-reopen-round6:
// can a stale continuation own the reopened board's dirty flag and payload?
// openWhiteboard() now starts a new board generation with a clean `dirty`
// flag, and persistSnapshot() captures that generation before the await and
// only commits while it still matches, so the pre-close continuation is
// rejected:
//
//   - an edit on the reopened board survives the pre-close continuation and
//     the next flush uploads it;
//   - the pre-close continuation cannot overwrite the reopened board's
//     payload after that board's edited save landed, so the next edit uploads
//     the reopened payload fields under the reopened artifactId;
//   - when the reopened board's save fails, the edit stays dirty and is
//     retried instead of being lost.
//
// Scalar assertions only.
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

test('an edit on the reopened board survives the stale pre-close continuation and is uploaded', async () => {
  const { state, collab, openClose, uploads } = makeBoard(['BOARD-A-close', 'BOARD-B-edit']);
  try {
    openBoard(openClose, 7, 'A');
    state.dirty = true;
    openClose.closeWhiteboard();
    assert.equal(uploads.length, 1, 'the close flush is in flight');
    openBoard(openClose, 9, 'B');
    assert.equal(state.dirty, false, 'the reopen starts clean instead of inheriting the unsettled flag');
    state.dirty = true; // the user edits the reopened board
    uploads[0].pending.resolve({});
    await settle();
    assert.equal(state.dirty, true, 'the stale continuation cannot clear the reopened edit dirty flag');
    assert.equal(state.artifact.payload.board, undefined, 'and never writes the old board into the new artifact');
    assert.equal(state.artifact.payload.from, 'B', 'the reopened payload fields are kept');
    const edit = collab.persistSnapshot();
    assert.equal(uploads.length, 2, 'the edited board is uploaded by the next flush');
    assert.equal(uploads[1].artifactId, 9, 'under the reopened artifactId');
    assert.equal(uploads[1].body.payload.board, 'BOARD-B-edit', 'with the reopened board');
    assert.equal(uploads[1].body.payload.from, 'B', 'and the reopened payload fields');
    uploads[1].pending.resolve({});
    await assert.doesNotReject(() => edit);
  } finally {
    restoreWindow();
  }
});

test('the stale pre-close continuation is rejected after the reopened board payload landed, and the next edit persists clean data', async () => {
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
    assert.equal(state.artifact.payload.board, 'BOARD-B-edit', 'the older pre-close continuation is rejected');
    assert.equal(state.artifact.payload.from, 'B', 'the reopened payload fields are kept');
    assert.equal(state.dirty, false, 'and the landed reopened save stays clean');
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads.length, 2, 'the rejected overwrite is not flushed back');
    state.dirty = true;
    const later = collab.persistSnapshot();
    assert.equal(uploads.length, 3, 'the next edit uploads');
    assert.equal(uploads[2].artifactId, 9, 'under the reopened artifactId');
    assert.equal(uploads[2].body.payload.board, 'BOARD-B-later', 'with the reopened board data');
    assert.equal(uploads[2].body.payload.from, 'B', 'and the reopened payload fields, not the stale board fields');
    uploads[2].pending.resolve({});
    await assert.doesNotReject(() => later);
  } finally {
    restoreWindow();
  }
});

test('a reopened-board save that fails keeps the edit dirty and is retried', async () => {
  const { state, collab, openClose, uploads } = makeBoard(['BOARD-A-close', 'BOARD-B-edit', 'BOARD-B-retry']);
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
    assert.equal(state.dirty, true, 'the stale continuation leaves the edit flag set');
    uploads[1].pending.reject(new Error('offline'));
    await assert.doesNotReject(() => flushB);
    assert.equal(state.dirty, true, 'the failed save keeps the edit pending');
    const retry = collab.persistSnapshot();
    assert.equal(uploads.length, 3, 'the failed edit is retried');
    assert.equal(uploads[2].artifactId, 9, 'under the reopened artifactId');
    assert.equal(uploads[2].body.payload.board, 'BOARD-B-retry', 'with the reopened board');
    assert.equal(uploads[2].body.payload.from, 'B', 'and the reopened payload fields');
    assert.equal(state.artifact.payload.board, undefined, 'the stale payload never landed on the artifact');
    uploads[2].pending.resolve({});
    await assert.doesNotReject(() => retry);
  } finally {
    restoreWindow();
  }
});
