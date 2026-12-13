// Throwing-global-accessor coverage around whiteboard snapshot saves:
// announceSaveFailure (src/js/whiteboard/collab.js) reads and calls
// window.showToast inside a try, so a throwing accessor, a throwing toast,
// a non-function toast, or a missing toast must never reject into the
// void-called snapshot flush (startSnapshotTimer / `void persistSnapshot()`)
// and the board must stay dirty for retry on every failure path.
//
// subscribe-throwing-cleanup.test.mjs already pins: a throwing showToast
// accessor on the PlexiAPI-accessor path, a throwing toast function on the
// transport-reject and error-result paths, the working-toast announcements,
// and the early-return skips. Still open, and pinned here as the remaining
// path x hazard matrix:
//   - throwing showToast accessor on transport-reject / error-result, and
//     a throwing toast function on both outer-catch paths (PlexiAPI and
//     updateArtifact accessors);
//   - non-function / absent showToast on every failure path (silent, dirty);
//   - the double read inside announceSaveFailure (typeof read returns a
//     function, the call read throws) -- a getter that flips between the
//     capability check and the invocation;
//   - showToast never being read at all on a successful flush or on a
//     PlexiAPI capability miss (counting getter: zero reads);
//   - the fallback announcement details ("network error" / "error") for
//     messageless rejections and error results, and a throwing
//     err.message / res.error.message getter falling through to the outer
//     catch announcement.
// Scalar assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';

const { createCollab } = await import('../../src/js/whiteboard/collab.js');

function makeCollab() {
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
  return { collab, state };
}

function captureWarns() {
  const warns = [];
  const original = console.warn;
  console.warn = (...args) => { warns.push(args); };
  return { warns, restore: () => { console.warn = original; } };
}

function installThrowingAccessor(obj, name, boom) {
  Object.defineProperty(obj, name, {
    configurable: true,
    get() { throw boom; },
  });
}

// Failure paths that reach announceSaveFailure, with the upload-attempt
// count each one should produce.
const FAILURE_PATHS = [
  {
    name: 'transport-reject', uploads: 1,
    setup(win, counter) {
      win.PlexiAPI = {
        updateArtifact: async () => { counter.uploads += 1; throw new Error('offline'); },
      };
    },
  },
  {
    name: 'error-result', uploads: 1,
    setup(win, counter) {
      win.PlexiAPI = {
        updateArtifact: async () => { counter.uploads += 1; return { error: { message: 'nope' } }; },
      };
    },
  },
  {
    name: 'api-accessor', uploads: 0,
    setup(win) {
      installThrowingAccessor(win, 'PlexiAPI', new Error('PlexiAPI accessor boom'));
    },
  },
  {
    name: 'method-accessor', uploads: 0,
    setup(win) {
      win.PlexiAPI = {};
      installThrowingAccessor(win.PlexiAPI, 'updateArtifact', new Error('updateArtifact accessor boom'));
    },
  },
];

// showToast hazards per failure path. The combos already pinned in
// subscribe-throwing-cleanup.test.mjs (api-accessor+accessor,
// transport-reject+function-throws, error-result+function-throws) are
// excluded; a working toast is pinned by the fallback-detail tests below.
const TOAST_HAZARDS = [
  {
    name: 'accessor-throws', skipFor: ['api-accessor'],
    setup(win) { installThrowingAccessor(win, 'showToast', new Error('showToast accessor boom')); },
  },
  {
    name: 'function-throws', skipFor: ['transport-reject', 'error-result'],
    setup(win) { win.showToast = () => { throw new Error('showToast boom'); }; },
  },
  {
    name: 'non-function',
    setup(win) { win.showToast = 'not-a-function'; },
  },
  {
    name: 'absent',
    setup(win) { delete win.showToast; },
  },
];

for (const path of FAILURE_PATHS) {
  for (const hazard of TOAST_HAZARDS) {
    if ((hazard.skipFor || []).includes(path.name)) continue;
    test(`persistSnapshot ${path.name} path survives a ${hazard.name} showToast`, async () => {
      const { collab, state } = makeCollab();
      const counter = { uploads: 0 };
      const win = {};
      path.setup(win, counter);
      hazard.setup(win);
      globalThis.window = win;
      const payloadBefore = state.artifact.payload;
      const { warns, restore } = captureWarns();
      try {
        await assert.doesNotReject(() => collab.persistSnapshot(),
          `${path.name}+${hazard.name}: the announcement must not reject into the flush`);
        assert.equal(state.dirty, true, `${path.name}+${hazard.name}: the failed snapshot stays dirty`);
        assert.equal(state.artifact.payload, payloadBefore,
          `${path.name}+${hazard.name}: a failed upload does not replace the board payload`);
        assert.equal(counter.uploads, path.uploads,
          `${path.name}+${hazard.name}: upload attempts`);
        assert.equal(warns.length, 0, `${path.name}+${hazard.name}: persistSnapshot never warns`);
      } finally {
        restore();
      }
    });
  }
}

// announceSaveFailure reads window.showToast twice (typeof check, then the
// call). A getter that yields a function on the first read and throws on
// the second must be swallowed at the call read, not reject.
for (const pathName of ['transport-reject', 'error-result', 'api-accessor']) {
  test(`persistSnapshot ${pathName} path survives a showToast accessor that throws on the call read`, async () => {
    const path = FAILURE_PATHS.find((p) => p.name === pathName);
    const { collab, state } = makeCollab();
    const counter = { uploads: 0 };
    const win = {};
    path.setup(win, counter);
    let reads = 0;
    const calls = [];
    Object.defineProperty(win, 'showToast', {
      configurable: true,
      get() {
        reads += 1;
        if (reads === 1) return (message, kind) => { calls.push({ message, kind }); };
        throw new Error('showToast second-read boom');
      },
    });
    globalThis.window = win;
    const { warns, restore } = captureWarns();
    try {
      await assert.doesNotReject(() => collab.persistSnapshot(),
        `${pathName}: a throwing second read must not reject into the flush`);
      assert.equal(reads, 2, `${pathName}: the typeof read and the call read both happened`);
      assert.equal(calls.length, 0, `${pathName}: the toast was never invoked (second read threw)`);
      assert.equal(state.dirty, true, `${pathName}: the failed snapshot stays dirty`);
      assert.equal(warns.length, 0, `${pathName}: persistSnapshot never warns`);
    } finally {
      restore();
    }
  });
}

function countingToast(win) {
  const counter = { reads: 0, calls: [] };
  Object.defineProperty(win, 'showToast', {
    configurable: true,
    get() {
      counter.reads += 1;
      return (message, kind) => { counter.calls.push({ message, kind }); };
    },
  });
  return counter;
}

test('persistSnapshot success never reads showToast and clears dirty', async () => {
  const { collab, state } = makeCollab();
  const win = {};
  const toast = countingToast(win);
  const seen = [];
  win.PlexiAPI = {
    updateArtifact: async (artifactId, body) => { seen.push([artifactId, body]); return {}; },
  };
  globalThis.window = win;
  const { warns, restore } = captureWarns();
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(toast.reads, 0, 'a successful flush never touches the toast global');
    assert.equal(toast.calls.length, 0);
    assert.equal(state.dirty, false, 'a successful flush clears dirty');
    assert.equal(seen.length, 1, 'the snapshot was uploaded once');
    assert.equal(seen[0][0], 7);
    assert.equal(state.artifact.payload.keep, 1, 'the upload payload keeps prior fields');
    assert.equal(state.artifact.payload.board, JSON.stringify({ strokes: [] }),
      'the board payload is replaced with the serialized board');
    assert.equal(warns.length, 0);
  } finally {
    restore();
  }
});

for (const mood of ['absent-api', 'missing-method', 'non-function-method']) {
  test(`persistSnapshot ${mood} capability miss never reads showToast and clears dirty`, async () => {
    const { collab, state } = makeCollab();
    const win = {};
    const toast = countingToast(win);
    if (mood === 'missing-method') win.PlexiAPI = {};
    else if (mood === 'non-function-method') win.PlexiAPI = { updateArtifact: 'not-a-function' };
    globalThis.window = win;
    const { warns, restore } = captureWarns();
    try {
      await assert.doesNotReject(() => collab.persistSnapshot());
      assert.equal(toast.reads, 0, `${mood}: a capability miss never announces`);
      assert.equal(toast.calls.length, 0);
      assert.equal(state.dirty, false, `${mood}: a plain capability miss keeps the flush a no-op`);
      assert.equal(warns.length, 0);
    } finally {
      restore();
    }
  });
}

// Fallback announcement details with a working toast: messageless
// transport rejections announce "network error"; messageless error
// results announce "error". Exact strings pin the `(err && err.message)
// || fallback` / `res.error.message || fallback` construction that feeds
// announceSaveFailure.
for (const [mood, thrown] of [
  ['null rejection', null],
  ['messageless rejection', {}],
  ['empty-message rejection', new Error('')],
]) {
  test(`persistSnapshot announces the network-error fallback for a ${mood}`, async () => {
    const { collab, state } = makeCollab();
    const toasts = [];
    globalThis.window = {
      PlexiAPI: { updateArtifact: async () => { throw thrown; } },
      showToast: (message, kind) => { toasts.push({ message, kind }); },
    };
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(toasts.length, 1, `${mood}: announced once`);
    assert.equal(toasts[0].message, 'Whiteboard save failed: network error');
    assert.equal(toasts[0].kind, 'error');
    assert.equal(state.dirty, true, `${mood}: stays dirty`);
  });
}

for (const [mood, res] of [
  ['messageless error object', { error: {} }],
  ['empty-message error object', { error: { message: '' } }],
  ['string error', { error: 'boom-string' }],
]) {
  test(`persistSnapshot announces the error fallback for a ${mood}`, async () => {
    const { collab, state } = makeCollab();
    const toasts = [];
    globalThis.window = {
      PlexiAPI: { updateArtifact: async () => res },
      showToast: (message, kind) => { toasts.push({ message, kind }); },
    };
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(toasts.length, 1, `${mood}: announced once`);
    assert.equal(toasts[0].message, 'Whiteboard save failed: error');
    assert.equal(toasts[0].kind, 'error');
    assert.equal(state.dirty, true, `${mood}: stays dirty`);
  });
}

// A rejected value whose `message` getter throws: evaluating the inner
// catch's detail throws before announceSaveFailure runs, so the outer
// catch announces the getter's own error instead. Still one announcement,
// still dirty, never a rejection.
test('persistSnapshot survives a rejection whose message getter throws', async () => {
  const { collab, state } = makeCollab();
  const toasts = [];
  const thrown = {};
  Object.defineProperty(thrown, 'message', {
    get() { throw new Error('message getter boom'); },
  });
  globalThis.window = {
    PlexiAPI: { updateArtifact: async () => { throw thrown; } },
    showToast: (message, kind) => { toasts.push({ message, kind }); },
  };
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(toasts.length, 1, 'the outer catch announces the getter failure once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: message getter boom');
  assert.equal(toasts[0].kind, 'error');
  assert.equal(state.dirty, true, 'stays dirty');
});

// Same fall-through for res.error.message: reading the detail of an
// error result throws, the outer catch announces that failure, and a
// throwing toast on top of it still cannot reject the flush.
test('persistSnapshot survives a throwing res.error.message getter under a throwing toast', async () => {
  const { collab, state } = makeCollab();
  const errorObj = {};
  Object.defineProperty(errorObj, 'message', {
    get() { throw new Error('error message getter boom'); },
  });
  globalThis.window = {
    PlexiAPI: { updateArtifact: async () => ({ error: errorObj }) },
    showToast: () => { throw new Error('showToast boom'); },
  };
  const { warns, restore } = captureWarns();
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(state.dirty, true, 'stays dirty');
    assert.equal(warns.length, 0, 'persistSnapshot never warns');
  } finally {
    restore();
  }
});
