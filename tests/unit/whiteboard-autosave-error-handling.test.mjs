// Regression: persistSnapshot() awaited PlexiAPI.updateArtifact() without a
// catch. A transport failure (offline, DNS, abort) rejects instead of returning
// {error}, so every autosave caller -- all of which use `void
// persistSnapshot()` -- produced an unhandled rejection and the user saw no
// save-failure feedback at all. The board must stay dirty so a later autosave
// retries it, and the failure must be announced through the existing toast.
import test from 'node:test';
import assert from 'node:assert/strict';

const { createCollab } = await import('../../src/js/whiteboard/collab.js');

function makeCollab(updateArtifact) {
  const toasts = [];
  const state = {
    artifactId: 'artifact-1',
    artifact: { payload: {} },
    closed: false,
    readOnly: false,
    dirty: true,
  };
  globalThis.window = {
    PlexiAPI: { updateArtifact },
    showToast(message, kind) { toasts.push({ message, kind }); },
  };
  const collab = createCollab({
    MODAL_ID: 'wb',
    SNAPSHOT_INTERVAL_MS: 10000,
    CURSOR_THROTTLE_MS: 50,
    MAX_CURSORS_AGE_MS: 8000,
    state,
    $: () => null,
    currentUserId: () => 'me',
    currentUserName: () => 'Me',
    colorForPeer: () => '#fff',
    serializeBoard: () => JSON.stringify({ strokes: [] }),
    applyView() {},
    shapeById: () => null,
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
  return { collab, state, toasts };
}

test('a rejected snapshot upload is announced and stays dirty for retry', async () => {
  const { collab, state, toasts } = makeCollab(async () => {
    throw new Error('offline');
  });

  await assert.doesNotReject(() => collab.persistSnapshot());

  assert.equal(toasts.length, 1, 'the save failure must reach the user');
  assert.match(toasts[0].message, /^Whiteboard save failed: offline$/);
  assert.equal(toasts[0].kind, 'error');
  assert.equal(state.dirty, true, 'a failed save must remain pending');
});

test('a successful snapshot still clears the dirty flag', async () => {
  const { collab, state, toasts } = makeCollab(async () => ({ artifact: { id: 'artifact-1' } }));

  await collab.persistSnapshot();

  assert.equal(toasts.length, 0);
  assert.equal(state.dirty, false);
});
