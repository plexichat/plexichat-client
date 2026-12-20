// Round-5 cold quadrants adjacent to whiteboard-collab-persist-inflight-round4:
// close re-entry and failure propagation during teardown. Round 4 pinned the
// success continuation of a flush that was already in flight when
// closeWhiteboard() tore the board down. Still unpinned, and pinned here
// (characterization of current behavior):
//
//   - close re-entry: closeWhiteboard() void-calls persistSnapshot() again
//     while an autosave flush is still awaiting its upload, so the close flush
//     overlaps it (dirty is not cleared until the first resolves). Both upload
//     under the pre-close artifactId, and neither continuation resurrects the
//     torn-down artifact;
//   - a flush re-entered after the teardown short-circuits on the guard before
//     serializing, uploading or announcing, so it leaves dirty exactly as the
//     close flush left it;
//   - failure propagation: a transport rejection or an {error} result from
//     the in-flight upload still announces after the teardown, leaves dirty
//     set (no retry can run while closed) and never assigns the payload;
//   - the post-teardown announcement stays best-effort: a throwing toast does
//     not reject into the void-called close flush.
//
// These pins record what the code does today; a fix that re-adjudicates after
// the await or suppresses post-close announcements should intentionally flip
// these dirty/toast assertions. Scalar assertions only.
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
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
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

// closeWhiteboard() tears the board down synchronously after void-calling the
// flush (open-close.js): closed, artifactId and artifact are all gone by the
// time the upload settles.
function tearDown(state) {
  state.closed = true;
  state.artifactId = null;
  state.artifact = null;
}

test('the close re-entry flush overlaps an in-flight autosave flush and both upload the pre-close board', async () => {
  const { collab, state } = makeCollab();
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
    const autosave = collab.persistSnapshot();
    assert.equal(uploads.length, 1, 'the autosave flush reached the upload');
    // closeWhiteboard() void-calls the flush before it tears the board down.
    const closeFlush = collab.persistSnapshot();
    assert.equal(uploads.length, 2, 'dirty is still set, so the close re-enters and uploads again');
    assert.equal(uploads[1].artifactId, 7, 'the close flush also uses the pre-close artifactId');
    assert.equal(uploads[1].body.payload.board, BOARD, 'the close flush builds its own payload');
    tearDown(state);
    pending[0].resolve({});
    await assert.doesNotReject(() => autosave);
    assert.equal(state.dirty, false, 'the autosave continuation clears dirty');
    pending[1].resolve({});
    await assert.doesNotReject(() => closeFlush);
    assert.equal(state.artifact, null, 'neither continuation resurrects the torn-down artifact');
    assert.equal(state.dirty, false, 'the close continuation leaves dirty cleared');
  } finally {
    restoreWindow();
  }
});

test('a flush re-entered after the teardown short-circuits before serializing, uploading or announcing', async () => {
  let serializes = 0;
  const { collab, state } = makeCollab({
    serializeBoard: () => { serializes += 1; return BOARD; },
  });
  const toasts = [];
  const pending = deferred();
  let uploads = 0;
  setWindow({
    PlexiAPI: {
      updateArtifact: () => {
        uploads += 1;
        return pending.promise;
      },
    },
    showToast: (message, kind) => toasts.push({ message, kind }),
  });
  try {
    const closeFlush = collab.persistSnapshot();
    assert.equal(serializes, 1, 'the close flush serialized once');
    tearDown(state);
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(serializes, 1, 'the re-entry never serializes the torn-down board');
    assert.equal(uploads, 1, 'the re-entry never uploads again');
    assert.equal(toasts.length, 0, 'the re-entry never announces');
    assert.equal(state.dirty, true, 'the skipped re-entry leaves dirty untouched');
    pending.resolve({});
    await assert.doesNotReject(() => closeFlush);
    assert.equal(state.dirty, false, 'the close continuation still clears dirty');
  } finally {
    restoreWindow();
  }
});

test('a transport rejection after the teardown announces and leaves dirty set without resurrecting the artifact', async () => {
  const { collab, state } = makeCollab();
  const toasts = [];
  const pending = deferred();
  let uploads = 0;
  setWindow({
    PlexiAPI: {
      updateArtifact: () => {
        uploads += 1;
        return pending.promise;
      },
    },
    showToast: (message, kind) => toasts.push({ message, kind }),
  });
  try {
    const closeFlush = collab.persistSnapshot();
    tearDown(state);
    pending.reject(new Error('offline during close'));
    await assert.doesNotReject(() => closeFlush);
    assert.equal(uploads, 1, 'one upload attempt');
    assert.equal(toasts.length, 1, 'the post-teardown failure still announces once');
    assert.equal(toasts[0].message, 'Whiteboard save failed: offline during close');
    assert.equal(toasts[0].kind, 'error');
    assert.equal(state.dirty, true, 'the failed close flush stays dirty (no retry can run while closed)');
    assert.equal(state.artifact, null, 'the error continuation never resurrects the artifact');
  } finally {
    restoreWindow();
  }
});

test('an error result after the teardown announces and leaves dirty set without assigning the payload', async () => {
  const { collab, state } = makeCollab();
  const toasts = [];
  const pending = deferred();
  setWindow({
    PlexiAPI: {
      updateArtifact: () => pending.promise,
    },
    showToast: (message, kind) => toasts.push({ message, kind }),
  });
  try {
    const closeFlush = collab.persistSnapshot();
    tearDown(state);
    pending.resolve({ error: { message: 'nope during close' } });
    await assert.doesNotReject(() => closeFlush);
    assert.equal(toasts.length, 1, 'the post-teardown error result still announces once');
    assert.equal(toasts[0].message, 'Whiteboard save failed: nope during close');
    assert.equal(toasts[0].kind, 'error');
    assert.equal(state.dirty, true, 'the error path returns before clearing dirty');
    assert.equal(state.artifact, null, 'the torn-down artifact is never assigned');
  } finally {
    restoreWindow();
  }
});

test('a throwing toast during the post-teardown announcement does not reject into the close flush', async () => {
  const { collab, state } = makeCollab();
  setWindow({
    PlexiAPI: {
      updateArtifact: async () => { throw new Error('offline'); },
    },
    showToast: () => { throw new Error('toast boom'); },
  });
  try {
    const closeFlush = collab.persistSnapshot();
    tearDown(state);
    await assert.doesNotReject(() => closeFlush);
    assert.equal(state.dirty, true, 'a swallowed announcement still leaves the board dirty');
    assert.equal(state.artifact, null, 'no artifact resurrection');
  } finally {
    restoreWindow();
  }
});
