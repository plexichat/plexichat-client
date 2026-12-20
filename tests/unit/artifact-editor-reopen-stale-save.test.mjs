// Reopening the artifact editor while the previous artifact's autosave is
// still awaiting its REST write must not let that continuation land in the
// reopened editor. Without an open-generation guard the late save broadcasts
// the old payload under the NEW artifact id and marks the reopened artifact
// saved -- clearing the dirty flag of an edit the user just made and
// overwriting its rev with the old artifact's durable revision. This is the
// artifact-editor analogue of the whiteboard's board-generation guard.
//
// artifact-editor.js imports CodeMirror and touches ``document`` at load, so
// it cannot be imported here; slice autosave() out and run it with the closure
// variables and the ``window`` surface it expects, the way the other
// source-driven editor tests in this suite do.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const editor = fs.readFileSync(
  new URL('../../src/js/artifact-editor.js', import.meta.url),
  'utf8',
);

/** Slice a top-level function out of the source by brace matching. */
function extractFunction(text, signature) {
  const start = text.indexOf(signature);
  assert.ok(start !== -1, `${signature} is present`);
  const open = text.indexOf('{', start);
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === '{') depth += 1;
    else if (text[index] === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  throw new Error(`unterminated ${signature}`);
}

const AUTOSAVE = extractFunction(editor, 'async function autosave(');
const HANDLE_REJECTED = extractFunction(editor, 'async function handleRemoteRejected(');

/** Build a callable autosave() bound to the given state, window and hooks. */
function buildAutosave(state, window_, hooks = {}) {
  const factory = new Function(
    'state',
    'currentContent',
    'artifactRev',
    'markSaved',
    'markLive',
    'applyRemoteContent',
    'showConflictBar',
    'hideConflictBar',
    'window',
    `${AUTOSAVE}\nreturn autosave;`,
  );
  return factory(
    state,
    hooks.currentContent || (() => 'hello'),
    hooks.artifactRev || (() => 0),
    hooks.markSaved || (() => {}),
    hooks.markLive || (() => {}),
    hooks.applyRemoteContent || (() => {}),
    hooks.showConflictBar || (() => {}),
    hooks.hideConflictBar || (() => {}),
    window_,
  );
}

function deferred() {
  let resolve;
  const promise = new Promise((settle) => { resolve = settle; });
  return { promise, resolve };
}

/** Build a callable handleRemoteRejected() bound to the given state/window. */
function buildHandleRejected(state, window_, hooks = {}) {
  const factory = new Function(
    'state',
    'currentContent',
    'artifactRev',
    'applyRemoteContent',
    'showConflictBar',
    'window',
    `${HANDLE_REJECTED}\nreturn handleRemoteRejected;`,
  );
  return factory(
    state,
    hooks.currentContent || (() => 'hello'),
    hooks.artifactRev || (() => 0),
    hooks.applyRemoteContent || (() => {}),
    hooks.showConflictBar || (() => {}),
    window_,
  );
}

/** The state of an open editor, as openEditor() leaves it. */
function freshState(overrides = {}) {
  return {
    readOnly: false,
    artifactId: 'a1',
    rev: 3,
    language: 'js',
    conflictCopy: null,
    dirty: true,
    openGeneration: 1,
    ...overrides,
  };
}

/** What a reopen does: swap the artifact and bump the open generation. */
function reopen(state, artifactId, rev) {
  state.artifactId = artifactId;
  state.rev = rev;
  state.language = 'python';
  state.dirty = true;
  state.openGeneration += 1;
}

test('a save that lands after another artifact was opened leaves the reopened editor alone', async () => {
  const pending = deferred();
  const ops = [];
  const saved = [];
  const state = freshState();
  const window_ = {
    PlexiAPI: {
      updateArtifact(id) {
        assert.equal(id, 'a1', 'the old artifact is the one persisted');
        return pending.promise;
      },
    },
    WebSocketManager: {
      sendArtifactOp(...args) { ops.push(args); },
    },
    showToast() {},
  };
  const autosave = buildAutosave(state, window_, { markSaved: (rev) => saved.push(rev) });

  const inFlight = autosave();
  // Close A and open B while A's write is still awaiting the server.
  reopen(state, 'b2', 10);

  pending.resolve({ rev: 4 });
  await inFlight;

  assert.deepEqual(ops, [], 'no op is broadcast under the reopened artifact id');
  assert.deepEqual(saved, [], 'the reopened artifact is not marked saved');
  assert.equal(state.rev, 10, 'the reopened artifact keeps its own rev');
  assert.equal(state.dirty, true, 'the reopened artifact keeps its unsaved edit');
});

test('a 409 refetch that lands after a reopen does not apply the old artifact to the new one', async () => {
  const pendingSave = deferred();
  const pendingFetch = deferred();
  const applied = [];
  const state = freshState();
  const window_ = {
    PlexiAPI: {
      updateArtifact() { return pendingSave.promise; },
      getArtifact(id) {
        assert.equal(id, 'a1', 'the refetch targets the artifact being saved');
        return pendingFetch.promise;
      },
    },
    WebSocketManager: { sendArtifactOp() {} },
    showToast() {},
  };
  const autosave = buildAutosave(state, window_, {
    artifactRev: (artifact) => Number(artifact?.rev) || 0,
    applyRemoteContent: (...args) => applied.push(args),
  });

  const inFlight = autosave();
  pendingSave.resolve({ error: { code: 409 } });
  // Let the 409 branch reach its refetch before the reopen happens.
  await new Promise((resolve) => setImmediate(resolve));

  reopen(state, 'b2', 10);
  pendingFetch.resolve({ artifact: { rev: 5, payload: { content: 'old remote text' } } });
  await inFlight;

  assert.deepEqual(applied, [], 'the old artifact remote content is not applied to the reopened one');
  assert.equal(state.rev, 10);
  assert.equal(state.dirty, true);
});

test('a save that lands while the same artifact stays open still commits', async () => {
  const pending = deferred();
  const ops = [];
  const saved = [];
  const state = freshState();
  const window_ = {
    PlexiAPI: { updateArtifact() { return pending.promise; } },
    WebSocketManager: { sendArtifactOp(...args) { ops.push(args); } },
    showToast() {},
  };
  const autosave = buildAutosave(state, window_, {
    markSaved: (rev) => {
      saved.push(rev);
      state.rev = rev;
      state.dirty = false;
    },
  });

  const inFlight = autosave();
  pending.resolve({ rev: 4 });
  await inFlight;

  assert.equal(ops.length, 1);
  assert.equal(ops[0][0], 'a1');
  assert.deepEqual(saved, [4]);
  assert.equal(state.rev, 4);
  assert.equal(state.dirty, false, 'a completed save clears the dirty flag');
});

test('a rejected-op refetch that lands after a reopen does not re-base the new artifact', async () => {
  const pendingFetch = deferred();
  const applied = [];
  const state = freshState({ rev: 3 });
  const window_ = {
    PlexiAPI: {
      getArtifact(id) {
        assert.equal(id, 'a1', 'the refetch targets the artifact that was rejected');
        return pendingFetch.promise;
      },
    },
    WebSocketManager: { clientId: 'c1' },
    showToast() {},
  };
  const handle = buildHandleRejected(state, window_, {
    artifactRev: (artifact) => Number(artifact?.rev) || 0,
    applyRemoteContent: (...args) => applied.push(args),
  });

  const inFlight = handle('a1', { op: { client_id: 'c1', rev: 3 } });
  // Let the handler reach its refetch before the reopen happens.
  await new Promise((resolve) => setImmediate(resolve));

  // Reopened artifact B has its own (older) rev; A's committed rev is newer.
  reopen(state, 'b2', 2);
  pendingFetch.resolve({
    artifact: { rev: 5, payload: { content: 'old remote text', language: 'js' } },
  });
  await inFlight;

  assert.deepEqual(applied, [], 'the old artifact revision is not applied to the reopened one');
  assert.equal(state.rev, 2, 'the reopened artifact keeps its own rev');
  assert.equal(state.dirty, true, 'the reopened artifact keeps its unsaved edit');
});

test('opening an artifact bumps the open generation', () => {
  assert.match(
    editor,
    /state\.openGeneration = \(state\.openGeneration \|\| 0\) \+ 1;/,
    'openEditor() starts a new generation so an older save can detect the reopen',
  );
});
