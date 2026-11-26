import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The artifact editor's autosave() persisted with a block-scoped
// ``const res = await window.PlexiAPI.updateArtifact(...)`` but read ``res``
// again *outside* that block to pick the durable revision for the broadcast
// and markSaved. In JavaScript the later read resolves to an undeclared name,
// so a successful save threw ``ReferenceError: res is not defined`` -- the op
// was never fanned out and the editor never marked saved. The block-scoped
// declaration is now a function-scoped ``let res``.
//
// artifact-editor.js imports CodeMirror and touches ``document`` at load, so it
// cannot be imported here; slice autosave() out and run it with the closure
// variables and the ``window`` surface it expects, the way the other
// source-driven tests in this suite do.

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

/**
 * Build a callable autosave() bound to the given closure variables and window.
 * @param {object} state - The editor state.
 * @param {object} window - The window surface autosave reaches into.
 * @param {object} hooks - markSaved/markLive/... stubs.
 * @returns {() => Promise<void>}
 */
function buildAutosave(state, window, hooks) {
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
    window,
  );
}

function freshState() {
  return { readOnly: false, artifactId: 'a1', rev: 3, language: 'js', conflictCopy: null };
}

test('a successful save completes and broadcasts with the server-echoed rev', async () => {
  const saved = [];
  const live = [];
  const ops = [];
  const window_ = {
    PlexiAPI: {
      async updateArtifact() {
        return { rev: 42 };
      },
    },
    WebSocketManager: {
      sendArtifactOp(...args) {
        ops.push(args);
      },
    },
    showToast() {},
  };

  const autosave = buildAutosave(freshState(), window_, {
    markSaved: (rev) => saved.push(rev),
    markLive: (actor) => live.push(actor),
  });

  // The old block-scoped ``res`` made this reject with a ReferenceError.
  await autosave();

  assert.deepEqual(saved, [42], 'the durable rev from the echo is committed');
  assert.equal(ops.length, 1, 'the committed op is fanned out exactly once');
  assert.equal(ops[0][0], 'a1');
  assert.equal(ops[0][1], 'edit');
  assert.equal(ops[0][2].rev, 42);
});

test('a save with no API still falls back to the local next rev', async () => {
  const saved = [];
  const ops = [];
  const window_ = {
    WebSocketManager: {
      sendArtifactOp(...args) {
        ops.push(args);
      },
    },
  };

  const autosave = buildAutosave(freshState(), window_, {
    markSaved: (rev) => saved.push(rev),
  });

  await autosave();

  assert.deepEqual(saved, [4], 'state.rev + 1 is used when nothing echoes back');
  assert.equal(ops.length, 1);
  assert.equal(ops[0][2].rev, 4);
});

test('a refused save stays dirty and never broadcasts', async () => {
  const saved = [];
  const ops = [];
  const window_ = {
    PlexiAPI: {
      async updateArtifact() {
        return { error: { message: 'forbidden' } };
      },
    },
    WebSocketManager: {
      sendArtifactOp(...args) {
        ops.push(args);
      },
    },
    showToast() {},
  };

  const autosave = buildAutosave(freshState(), window_, {
    markSaved: (rev) => saved.push(rev),
  });

  await autosave();

  assert.deepEqual(saved, [], 'a refused write is not marked saved');
  assert.deepEqual(ops, [], 'a refused write is not fanned out to peers');
});
