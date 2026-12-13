// Second-order hostile-error coverage around whiteboard snapshot saves.
//
// whiteboard-collab-announce-failures.test.mjs pins the first-order matrix
// around persistSnapshot/announceSaveFailure in collab.js: throwing
// showToast accessor/function, non-function/absent toast, the showToast
// call-read flip on three paths, zero toast reads on success/capability
// miss, fallback details, and first-level throwing err.message /
// res.error.message getters falling through to the outer catch.
//
// Still open, and pinned here:
//   - a hostile error shape reaching the OUTER catch itself: its
//     `message` getter throws, so evaluating the outer catch's detail
//     used to reject into the void-called flush. Sources: the PlexiAPI
//     and updateArtifact accessors throwing a hostile object, a
//     transport rejection / res.error / res.error.message getter
//     throwing a hostile object as the first-level failure. The outer
//     catch must fall back to "network error", stay dirty, and resolve.
//     (A first-level getter throwing a PLAIN Error still announces that
//     error's message via the outer catch, as before.)
//   - the remaining double-read flips: showToast call-read on the
//     updateArtifact-accessor path, a second-read showToast that is a
//     different working function or a non-function, updateArtifact
//     method flips (second read is another function, or throws), and
//     window.PlexiAPI flips (second read undefined vs first undefined);
//   - the window global itself being null/absent on the flush;
//   - falsy/empty success results (`res` nullish, `res.error` falsy)
//     clearing dirty with zero toast reads and the payload replaced;
//   - sync (non-async) updateArtifact throw/error-result, non-string
//     err.message coercion (number, toString object, throwing toString,
//     Symbol), the updateArtifact `this`/args/identity on success, and
//     exactly two showToast reads for one working announcement.
// Scalar assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';

const { createCollab } = await import('../../src/js/whiteboard/collab.js');

function makeCollab(serializeBoard) {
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
    serializeBoard: serializeBoard || (() => JSON.stringify({ strokes: [] })),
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

// An object whose `message` getter throws a plain Error.
function hostileMessage(msg) {
  const obj = {};
  Object.defineProperty(obj, 'message', {
    get() { throw new Error(msg); },
  });
  return obj;
}

// An object whose `message` getter throws another hostile object, so a
// handler that falls through to an outer catch re-reads `message` on a
// hostile shape a second time.
function hostileMessageOfHostile(msg) {
  const inner = hostileMessage(msg);
  const obj = {};
  Object.defineProperty(obj, 'message', {
    get() { throw inner; },
  });
  return obj;
}

function workingToast(win) {
  const toasts = [];
  win.showToast = (message, kind) => { toasts.push({ message, kind }); };
  return toasts;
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

// --- Hostile error shapes reaching the outer catch -------------------------

const HOSTILE_SOURCES = [
  {
    name: 'api-accessor throws hostile', uploads: 0,
    setup(win) {
      installThrowingAccessor(win, 'PlexiAPI', hostileMessage('api hostile getter'));
    },
  },
  {
    name: 'method-accessor throws hostile', uploads: 0,
    setup(win) {
      win.PlexiAPI = {};
      installThrowingAccessor(win.PlexiAPI, 'updateArtifact', hostileMessage('method hostile getter'));
    },
  },
  {
    name: 'transport rejection getter throws hostile', uploads: 1,
    setup(win, counter) {
      win.PlexiAPI = {
        updateArtifact: async () => { counter.uploads += 1; throw hostileMessageOfHostile('second level'); },
      };
    },
  },
  {
    name: 'res.error getter throws hostile', uploads: 1,
    setup(win, counter) {
      const res = {};
      Object.defineProperty(res, 'error', {
        get() { throw hostileMessage('res.error hostile'); },
      });
      win.PlexiAPI = { updateArtifact: async () => { counter.uploads += 1; return res; } };
    },
  },
  {
    name: 'res.error.message getter throws hostile', uploads: 1,
    setup(win, counter) {
      win.PlexiAPI = {
        updateArtifact: async () => { counter.uploads += 1; return { error: hostileMessageOfHostile('res.error.message hostile') }; },
      };
    },
  },
];

for (const source of HOSTILE_SOURCES) {
  test(`persistSnapshot survives ${source.name} at the outer catch`, async () => {
    const { collab, state } = makeCollab();
    const counter = { uploads: 0 };
    const win = {};
    source.setup(win, counter);
    const toasts = workingToast(win);
    globalThis.window = win;
    const payloadBefore = state.artifact.payload;
    const { warns, restore } = captureWarns();
    try {
      await assert.doesNotReject(() => collab.persistSnapshot(),
        `${source.name}: reading the outer detail must not reject into the flush`);
      assert.equal(state.dirty, true, `${source.name}: stays dirty`);
      assert.equal(state.artifact.payload, payloadBefore,
        `${source.name}: a failed upload does not replace the board payload`);
      assert.equal(counter.uploads, source.uploads, `${source.name}: upload attempts`);
      assert.equal(toasts.length, 1, `${source.name}: announced once with the fallback`);
      assert.equal(toasts[0].message, 'Whiteboard save failed: network error');
      assert.equal(toasts[0].kind, 'error');
      assert.equal(warns.length, 0, `${source.name}: persistSnapshot never warns`);
    } finally {
      restore();
    }
  });
}

test('persistSnapshot survives a hostile outer error under a throwing showToast accessor', async () => {
  const { collab, state } = makeCollab();
  const win = {};
  installThrowingAccessor(win, 'PlexiAPI', hostileMessage('api hostile getter'));
  installThrowingAccessor(win, 'showToast', new Error('showToast accessor boom'));
  globalThis.window = win;
  const { warns, restore } = captureWarns();
  try {
    await assert.doesNotReject(() => collab.persistSnapshot(),
      'hostile outer detail plus a throwing toast accessor must not reject');
    assert.equal(state.dirty, true, 'stays dirty');
    assert.equal(warns.length, 0, 'persistSnapshot never warns');
  } finally {
    restore();
  }
});

// Contrast: a first-level getter throwing a PLAIN Error keeps the prior
// fallthrough announcement (the outer catch reads that Error's message).
test('persistSnapshot announces a plain res.error getter failure via the outer catch', async () => {
  const { collab, state } = makeCollab();
  const res = {};
  Object.defineProperty(res, 'error', {
    get() { throw new Error('res.error plain boom'); },
  });
  const win = { PlexiAPI: { updateArtifact: async () => res } };
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: res.error plain boom');
  assert.equal(toasts[0].kind, 'error');
  assert.equal(state.dirty, true, 'stays dirty');
});

// --- Remaining double-read flips -------------------------------------------

test('persistSnapshot method-accessor path survives a showToast accessor that throws on the call read', async () => {
  const { collab, state } = makeCollab();
  const win = { PlexiAPI: {} };
  installThrowingAccessor(win.PlexiAPI, 'updateArtifact', new Error('updateArtifact accessor boom'));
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
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(reads, 2, 'the typeof read and the call read both happened');
    assert.equal(calls.length, 0, 'the toast was never invoked (second read threw)');
    assert.equal(state.dirty, true, 'stays dirty');
    assert.equal(warns.length, 0, 'persistSnapshot never warns');
  } finally {
    restore();
  }
});

test('persistSnapshot invokes the second-read showToast, not the typeof-read one', async () => {
  const { collab, state } = makeCollab();
  const firstCalls = [];
  const secondCalls = [];
  let reads = 0;
  const win = {
    PlexiAPI: { updateArtifact: async () => { throw new Error('offline'); } },
  };
  Object.defineProperty(win, 'showToast', {
    configurable: true,
    get() {
      reads += 1;
      return reads === 1
        ? (message, kind) => { firstCalls.push({ message, kind }); }
        : (message, kind) => { secondCalls.push({ message, kind }); };
    },
  });
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(reads, 2, 'exactly the typeof read and the call read');
  assert.equal(firstCalls.length, 0, 'the capability-check function is never invoked');
  assert.equal(secondCalls.length, 1, 'the call-read function is invoked once');
  assert.equal(secondCalls[0].message, 'Whiteboard save failed: offline');
  assert.equal(secondCalls[0].kind, 'error');
  assert.equal(state.dirty, true, 'stays dirty');
});

test('persistSnapshot survives a showToast that turns non-function on the call read', async () => {
  const { collab, state } = makeCollab();
  const firstCalls = [];
  let reads = 0;
  const win = {
    PlexiAPI: { updateArtifact: async () => ({ error: { message: 'nope' } }) },
  };
  Object.defineProperty(win, 'showToast', {
    configurable: true,
    get() {
      reads += 1;
      return reads === 1 ? (message, kind) => { firstCalls.push({ message, kind }); } : 'nope';
    },
  });
  globalThis.window = win;
  const { warns, restore } = captureWarns();
  try {
    await assert.doesNotReject(() => collab.persistSnapshot(),
      'calling a non-function second read must not reject into the flush');
    assert.equal(reads, 2, 'the typeof read and the call read both happened');
    assert.equal(firstCalls.length, 0, 'the capability-check function is never invoked');
    assert.equal(state.dirty, true, 'stays dirty');
    assert.equal(warns.length, 0, 'persistSnapshot never warns');
  } finally {
    restore();
  }
});

test('persistSnapshot invokes the second-read updateArtifact when the method getter flips', async () => {
  const { collab, state } = makeCollab();
  const firstCalls = [];
  const secondCalls = [];
  let reads = 0;
  const api = {};
  Object.defineProperty(api, 'updateArtifact', {
    configurable: true,
    get() {
      reads += 1;
      if (reads === 1) {
        return async (...args) => { firstCalls.push(args); return {}; };
      }
      return async (...args) => { secondCalls.push(args); throw new Error('second-read offline'); };
    },
  });
  const win = { PlexiAPI: api };
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(reads, 2, 'the capability read and the call read');
  assert.equal(firstCalls.length, 0, 'the capability-check method is never invoked');
  assert.equal(secondCalls.length, 1, 'the call-read method is invoked once');
  assert.equal(secondCalls[0][0], 7, 'the artifact id is the call argument');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: second-read offline');
  assert.equal(state.dirty, true, 'stays dirty');
});

test('persistSnapshot survives an updateArtifact method getter that throws on the call read', async () => {
  const { collab, state } = makeCollab();
  const firstCalls = [];
  let reads = 0;
  const api = {};
  Object.defineProperty(api, 'updateArtifact', {
    configurable: true,
    get() {
      reads += 1;
      if (reads === 1) return async (...args) => { firstCalls.push(args); return {}; };
      throw new Error('method call-read boom');
    },
  });
  const win = { PlexiAPI: api };
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(reads, 2, 'the capability read and the call read');
  assert.equal(firstCalls.length, 0, 'the capability-check method is never invoked');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: method call-read boom');
  assert.equal(toasts[0].kind, 'error');
  assert.equal(state.dirty, true, 'stays dirty');
});

test('persistSnapshot announces a failure when window.PlexiAPI turns undefined on the second read', async () => {
  const { collab, state } = makeCollab();
  const calls = [];
  let reads = 0;
  const win = {};
  Object.defineProperty(win, 'PlexiAPI', {
    configurable: true,
    get() {
      reads += 1;
      return reads === 1 ? { updateArtifact: async (...args) => { calls.push(args); return {}; } } : undefined;
    },
  });
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(reads, 2, 'the undefined check and the method read');
  assert.equal(calls.length, 0, 'the first-read method is never invoked');
  assert.equal(toasts.length, 1, 'announced once');
  assert.match(toasts[0].message, /^Whiteboard save failed: .*updateArtifact/);
  assert.equal(toasts[0].kind, 'error');
  assert.equal(state.dirty, true, 'stays dirty');
});

test('persistSnapshot capability miss on a first-read undefined PlexiAPI never reads updateArtifact or showToast', async () => {
  const { collab, state } = makeCollab();
  let apiReads = 0;
  const win = {};
  Object.defineProperty(win, 'PlexiAPI', {
    configurable: true,
    get() { apiReads += 1; return undefined; },
  });
  const toast = countingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(apiReads, 1, 'the undefined check short-circuits before any method read');
  assert.equal(toast.reads, 0, 'a capability miss never announces');
  assert.equal(state.dirty, false, 'a plain capability miss keeps the flush a no-op');
});

// --- The window global itself ----------------------------------------------

test('persistSnapshot stays dirty and resolves when window is null', async () => {
  const { collab, state } = makeCollab();
  globalThis.window = null;
  const { warns, restore } = captureWarns();
  try {
    await assert.doesNotReject(() => collab.persistSnapshot(),
      'a null window must not reject into the flush');
    assert.equal(state.dirty, true, 'stays dirty');
    assert.equal(warns.length, 0, 'persistSnapshot never warns');
  } finally {
    restore();
    globalThis.window = {};
  }
});

test('persistSnapshot stays dirty and resolves when window is absent', async () => {
  const { collab, state } = makeCollab();
  delete globalThis.window;
  const { warns, restore } = captureWarns();
  try {
    await assert.doesNotReject(() => collab.persistSnapshot(),
      'an absent window must not reject into the flush');
    assert.equal(state.dirty, true, 'stays dirty');
    assert.equal(warns.length, 0, 'persistSnapshot never warns');
  } finally {
    restore();
    globalThis.window = {};
  }
});

// --- Falsy success results ---------------------------------------------------

for (const [mood, res] of [
  ['null result', null],
  ['undefined result', undefined],
  ['null error', { error: null }],
  ['empty-string error', { error: '' }],
  ['false error', { error: false }],
]) {
  test(`persistSnapshot treats a ${mood} as success and never reads showToast`, async () => {
    const { collab, state } = makeCollab();
    const win = {};
    const toast = countingToast(win);
    let uploads = 0;
    win.PlexiAPI = { updateArtifact: async () => { uploads += 1; return res; } };
    globalThis.window = win;
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads, 1, `${mood}: uploaded once`);
    assert.equal(toast.reads, 0, `${mood}: success never touches the toast global`);
    assert.equal(toast.calls.length, 0);
    assert.equal(state.dirty, false, `${mood}: a non-error result clears dirty`);
    assert.equal(state.artifact.payload.board, JSON.stringify({ strokes: [] }),
      `${mood}: the board payload is replaced`);
    assert.equal(state.artifact.payload.keep, 1, `${mood}: prior payload fields are kept`);
  });
}

// --- Sync updateArtifact and detail coercion ---------------------------------

test('persistSnapshot announces a synchronous updateArtifact throw and stays dirty', async () => {
  const { collab, state } = makeCollab();
  const win = { PlexiAPI: { updateArtifact: () => { throw new Error('sync offline'); } } };
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: sync offline');
  assert.equal(state.dirty, true, 'stays dirty');
});

test('persistSnapshot announces a synchronous error-result upload and stays dirty', async () => {
  const { collab, state } = makeCollab();
  const win = { PlexiAPI: { updateArtifact: () => ({ error: { message: 'sync nope' } }) } };
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: sync nope');
  assert.equal(state.dirty, true, 'stays dirty');
});

for (const [mood, message, expected] of [
  ['numeric message', 42, 'Whiteboard save failed: 42'],
  ['toString message', { toString: () => 'objmsg' }, 'Whiteboard save failed: objmsg'],
]) {
  test(`persistSnapshot coerces a ${mood} rejection into the announcement`, async () => {
    const { collab, state } = makeCollab();
    const win = { PlexiAPI: { updateArtifact: async () => { throw { message }; } } };
    const toasts = workingToast(win);
    globalThis.window = win;
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(toasts.length, 1, `${mood}: announced once`);
    assert.equal(toasts[0].message, expected);
    assert.equal(toasts[0].kind, 'error');
    assert.equal(state.dirty, true, `${mood}: stays dirty`);
  });
}

for (const [mood, message] of [
  ['throwing-toString message', { toString() { throw new Error('toString boom'); } }],
  ['Symbol message', Symbol('detail')],
]) {
  test(`persistSnapshot survives a ${mood} rejection without announcing`, async () => {
    const { collab, state } = makeCollab();
    const win = { PlexiAPI: { updateArtifact: async () => { throw { message }; } } };
    const toasts = workingToast(win);
    globalThis.window = win;
    const { warns, restore } = captureWarns();
    try {
      await assert.doesNotReject(() => collab.persistSnapshot(),
        `${mood}: stringifying the detail must not reject into the flush`);
      assert.equal(toasts.length, 0, `${mood}: the announcement never reaches the toast`);
      assert.equal(state.dirty, true, `${mood}: stays dirty`);
      assert.equal(warns.length, 0, `${mood}: persistSnapshot never warns`);
    } finally {
      restore();
    }
  });
}

// --- Call shape and announcement read count ----------------------------------

test('persistSnapshot calls updateArtifact as a method with the exact body and assigns that payload', async () => {
  const { collab, state } = makeCollab();
  const seen = [];
  const api = {
    updateArtifact(...args) {
      seen.push({ receiver: this, args });
      return Promise.resolve({});
    },
  };
  const win = { PlexiAPI: api };
  const toast = countingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(seen.length, 1, 'uploaded once');
  assert.equal(seen[0].receiver, api, 'updateArtifact is invoked as a method of PlexiAPI');
  assert.equal(seen[0].args.length, 2, 'two call arguments');
  assert.equal(seen[0].args[0], 7, 'the artifact id');
  assert.deepEqual(Object.keys(seen[0].args[1]), ['payload'], 'the body carries only payload');
  assert.equal(seen[0].args[1].payload.keep, 1, 'prior payload fields are kept');
  assert.equal(seen[0].args[1].payload.board, JSON.stringify({ strokes: [] }),
    'the board is the serialized board');
  assert.equal(state.artifact.payload, seen[0].args[1].payload,
    'the assigned payload is the object that was uploaded');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toast.reads, 0, 'success never reads showToast');
});

test('persistSnapshot reads showToast exactly twice for one working announcement', async () => {
  const { collab, state } = makeCollab();
  const win = {
    PlexiAPI: { updateArtifact: async () => ({ error: { message: 'quota exceeded' } }) },
  };
  const toast = countingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(toast.reads, 2, 'the typeof read and the call read');
  assert.equal(toast.calls.length, 1, 'announced once');
  assert.equal(toast.calls[0].message, 'Whiteboard save failed: quota exceeded');
  assert.equal(toast.calls[0].kind, 'error');
  assert.equal(state.dirty, true, 'stays dirty');
});
