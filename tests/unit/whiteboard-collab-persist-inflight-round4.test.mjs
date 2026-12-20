// Round-4 cold quadrants after whiteboard-collab-accessor-flips-round3:
// persistSnapshot's in-flight continuation. The guard is adjudicated once,
// before the awaited updateArtifact call; nothing re-reads it afterwards.
// Still unpinned, and pinned here (characterization of current behavior):
//
//   - concurrent write vs close: closeWhiteboard() void-calls
//     persistSnapshot() and then synchronously tears the board down
//     (closed = true, artifactId = null, artifact = null). The upload
//     still goes out under the pre-close artifactId and the resolved
//     continuation still clears dirty, without resurrecting the
//     torn-down artifact and without announcing a success;
//   - concurrent writes: two flushes can overlap because dirty is not
//     cleared until the first upload resolves. Both upload, and an
//     out-of-order completion lets the OLDER continuation overwrite the
//     newer payload and clear dirty;
//   - stale-read re-adjudication: an edit that sets dirty during a
//     successful upload is cleared by the pre-await adjudication (no
//     retry), and an artifact swap during the await is not re-checked:
//     the payload built for the old artifact is assigned to the new one
//     and dirty is cleared.
//
// These pins record what the code does today; a fix that re-adjudicates
// after the await (generation token, artifact identity check) should
// intentionally flip the dirty/assignment assertions. Scalar assertions
// only.
import test from 'node:test';
import assert from 'node:assert/strict';

const { createCollab } = await import('../../src/js/whiteboard/collab.js');

const BOARD = JSON.stringify({ strokes: [] });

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
    serializeBoard: extra.serializeBoard || (() => BOARD),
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

test('close teardown during an in-flight flush uploads the pre-close board and clears dirty without touching the torn-down state', async () => {
  const { collab, state } = makeCollab();
  const uploads = [];
  const toasts = [];
  const pending = deferred();
  setWindow({
    PlexiAPI: {
      updateArtifact: (artifactId, body) => {
        uploads.push({ artifactId, body });
        return pending.promise;
      },
    },
    showToast: (message, kind) => toasts.push({ message, kind }),
  });
  try {
    // closeWhiteboard() void-calls the flush, then tears the board down
    // synchronously (open-close.js): the flush is already suspended on the
    // upload when the teardown lands.
    const flush = collab.persistSnapshot();
    assert.equal(uploads.length, 1, 'the close flush reached the upload before the teardown');
    state.closed = true;
    state.artifactId = null;
    state.artifact = null;
    pending.resolve({});
    await assert.doesNotReject(() => flush);
    assert.equal(uploads.length, 1, 'exactly one upload');
    assert.equal(uploads[0].artifactId, 7, 'uploaded under the artifactId read before the teardown');
    assert.equal(uploads[0].body.payload.board, BOARD, 'the payload was built before the teardown');
    assert.equal(state.artifact, null, 'the torn-down artifact is never resurrected');
    assert.equal(state.dirty, false, 'the resolved continuation still clears dirty after the close');
    assert.equal(toasts.length, 0, 'a successful upload never announces');
  } finally {
    restoreWindow();
  }
});

test('two overlapping flushes both upload and the older completion overwrites the newer payload', async () => {
  const boards = ['BOARD-A', 'BOARD-B'];
  let serializes = 0;
  const { collab, state } = makeCollab({ serializeBoard: () => boards[serializes++] });
  const uploads = [];
  const pending = [];
  setWindow({
    PlexiAPI: {
      updateArtifact: (artifactId, body) => {
        uploads.push({ artifactId, body });
        const d = deferred();
        pending.push(d);
        return d.promise;
      },
    },
  });
  try {
    const first = collab.persistSnapshot();
    const second = collab.persistSnapshot();
    assert.equal(uploads.length, 2, 'no in-flight dedupe: dirty is still set, so both flushes upload');
    assert.equal(uploads[0].body.payload.board, 'BOARD-A', 'the first flush uploads the first board');
    assert.equal(uploads[1].body.payload.board, 'BOARD-B', 'the second flush uploads the second board');
    assert.equal(state.dirty, true, 'dirty stays set while both uploads are in flight');
    pending[1].resolve({});
    await assert.doesNotReject(() => second);
    assert.equal(state.artifact.payload.board, 'BOARD-B', 'the newest completion assigns its payload');
    assert.equal(state.dirty, false, 'the newest completion clears dirty');
    pending[0].resolve({});
    await assert.doesNotReject(() => first);
    assert.equal(state.artifact.payload.board, 'BOARD-A', 'the older completion then overwrites it with the stale payload');
    assert.equal(state.dirty, false, 'and leaves dirty cleared');
  } finally {
    restoreWindow();
  }
});

test('an edit during an in-flight successful flush is cleared by the stale continuation and never retried', async () => {
  const { collab, state } = makeCollab();
  const pending = deferred();
  let uploads = 0;
  setWindow({
    PlexiAPI: {
      updateArtifact: () => {
        uploads += 1;
        return pending.promise;
      },
    },
  });
  try {
    const flush = collab.persistSnapshot();
    // A user edit lands while the upload is pending: the flag the flush
    // adjudicated before the await is still the same boolean.
    state.dirty = true;
    pending.resolve({});
    await assert.doesNotReject(() => flush);
    assert.equal(uploads, 1, 'one upload');
    assert.equal(state.dirty, false, 'the pre-await adjudication clears the edit dirty flag');
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads, 1, 'the lost edit is not retried: the next flush sees a clean board');
  } finally {
    restoreWindow();
  }
});

test('an artifact swap during the await is not re-adjudicated: the old payload is assigned to the new artifact', async () => {
  const { collab, state } = makeCollab();
  const original = { id: 7, payload: { from: 'original' } };
  const replacement = { id: 9, payload: { from: 'replacement' } };
  state.artifact = original;
  const ids = [];
  const pending = deferred();
  setWindow({
    PlexiAPI: {
      updateArtifact: (artifactId) => {
        ids.push(artifactId);
        return pending.promise;
      },
    },
  });
  try {
    const flush = collab.persistSnapshot();
    state.artifactId = 9;
    state.artifact = replacement;
    pending.resolve({});
    await assert.doesNotReject(() => flush);
    assert.equal(ids.length, 1, 'uploaded once');
    assert.equal(ids[0], 7, 'the upload used the guard-read artifactId');
    assert.equal(state.artifactId, 9, 'the current artifactId is the swapped-in one');
    assert.equal('board' in original.payload, false, 'the artifact the payload was built from is not assigned');
    assert.equal(replacement.payload.board, BOARD, 'the stale payload is assigned to the swapped-in artifact');
    assert.equal(state.dirty, false, 'the swap is not re-adjudicated before clearing dirty');
  } finally {
    restoreWindow();
  }
});
