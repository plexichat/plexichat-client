// Hostile-detail coverage around whiteboard snapshot saves, after
// whiteboard-collab-announce-failures.test.mjs (first-order throwing
// toast/accessor matrix) and whiteboard-collab-announce-failures-hostile
// .test.mjs (second-order hostile shapes reaching the outer catch of
// persistSnapshot in collab.js, plus the showToast / updateArtifact /
// PlexiAPI double-read flips).
//
// Still open, and pinned here:
//   - serializeBoard and the prior-payload copy ran BEFORE the guarded
//     try in persistSnapshot, so a throwing serialize (board encode
//     failure), a throwing artifact.payload getter, or an enumerable
//     payload key getter throwing during Object.assign rejected into
//     the void-called flush with no announcement. They now run inside
//     the try: plain throws announce their message, hostile shapes
//     fall back to "network error" via the guarded outer detail, the
//     board stays dirty, and nothing uploads. The success-path payload
//     assignment (a throwing payload setter) was already inside the
//     try; a hostile setter there must likewise stay dirty.
//   - the res.error double read (condition read, then detail read)
//     flipping to a different error object, a plain/hostile throw, a
//     string, or null (TypeError via the outer catch); a first-read
//     falsy res.error short-circuiting to success with exactly one
//     read; and the exact error/message read counts (2 / 1).
//   - the third window.PlexiAPI read at the call site (capability api
//     vs method api vs invoked api), a second-read null API, and
//     second-read string / methodless APIs degrading to a capability
//     miss.
//   - non-string detail coercion on the OUTER-catch and res.error
//     paths specifically (number / toString object announce coerced;
//     Symbol / throwing-toString never reach the toast), an accessor
//     throwing null at the outer catch, deeper hostile chains
//     (transport rejecting a level-2 shape, res.error.message
//     throwing a level-1 shape), primitive success results and
//     primitive truthy error values, and falsy / non-string
//     serializeBoard return values.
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

// Hostile detail shapes by level: level 0's `message` getter throws a
// plain Error(msg); level n>0 throws a level n-1 shape.
function hostile(level, msg) {
  const obj = {};
  Object.defineProperty(obj, 'message', {
    configurable: true,
    get() {
      if (level === 0) throw new Error(msg);
      throw hostile(level - 1, msg);
    },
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

// --- Serialize / payload construction inside the guarded try ----------------

test('persistSnapshot announces a throwing serializeBoard and stays dirty without uploading', async () => {
  let serializes = 0;
  const { collab, state } = makeCollab(() => { serializes += 1; throw new Error('serialize boom'); });
  let uploads = 0;
  const win = { PlexiAPI: { updateArtifact: async () => { uploads += 1; return {}; } } };
  const toasts = workingToast(win);
  globalThis.window = win;
  const payloadBefore = state.artifact.payload;
  const { warns, restore } = captureWarns();
  try {
    await assert.doesNotReject(() => collab.persistSnapshot(),
      'a serialize failure must not reject into the void-called flush');
    assert.equal(serializes, 1, 'serialized once');
    assert.equal(uploads, 0, 'nothing was uploaded');
    assert.equal(state.dirty, true, 'stays dirty');
    assert.equal(state.artifact.payload, payloadBefore, 'payload untouched');
    assert.equal(toasts.length, 1, 'announced once');
    assert.equal(toasts[0].message, 'Whiteboard save failed: serialize boom');
    assert.equal(toasts[0].kind, 'error');
    assert.equal(warns.length, 0, 'persistSnapshot never warns');
  } finally {
    restore();
  }
});

for (const [level, mood] of [[0, 'level-0 hostile'], [1, 'level-1 hostile']]) {
  test(`persistSnapshot falls back to network error for a ${mood} serializeBoard throw`, async () => {
    const { collab, state } = makeCollab(() => { throw hostile(level, 'serialize hostile'); });
    let uploads = 0;
    const win = { PlexiAPI: { updateArtifact: async () => { uploads += 1; return {}; } } };
    const toasts = workingToast(win);
    globalThis.window = win;
    const { warns, restore } = captureWarns();
    try {
      await assert.doesNotReject(() => collab.persistSnapshot(),
        `${mood}: a hostile serialize shape must not reject into the flush`);
      assert.equal(uploads, 0, `${mood}: nothing was uploaded`);
      assert.equal(state.dirty, true, `${mood}: stays dirty`);
      assert.equal(toasts.length, 1, `${mood}: announced once with the fallback`);
      assert.equal(toasts[0].message, 'Whiteboard save failed: network error');
      assert.equal(toasts[0].kind, 'error');
      assert.equal(warns.length, 0, `${mood}: persistSnapshot never warns`);
    } finally {
      restore();
    }
  });
}

test('persistSnapshot announces a throwing artifact.payload getter before any upload', async () => {
  let serializes = 0;
  const { collab, state } = makeCollab(() => { serializes += 1; return '{}'; });
  Object.defineProperty(state.artifact, 'payload', {
    configurable: true,
    get() { throw new Error('payload getter boom'); },
  });
  let uploads = 0;
  const win = { PlexiAPI: { updateArtifact: async () => { uploads += 1; return {}; } } };
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(serializes, 1, 'serialize ran before the payload copy');
  assert.equal(uploads, 0, 'nothing was uploaded');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: payload getter boom');
  assert.equal(toasts[0].kind, 'error');
});

test('persistSnapshot falls back to network error for a hostile artifact.payload getter', async () => {
  const { collab, state } = makeCollab();
  Object.defineProperty(state.artifact, 'payload', {
    configurable: true,
    get() { throw hostile(0, 'payload hostile'); },
  });
  let uploads = 0;
  const win = { PlexiAPI: { updateArtifact: async () => { uploads += 1; return {}; } } };
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'a hostile payload getter must not reject into the flush');
  assert.equal(uploads, 0, 'nothing was uploaded');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once with the fallback');
  assert.equal(toasts[0].message, 'Whiteboard save failed: network error');
});

test('persistSnapshot announces an enumerable payload key getter throwing during the copy', async () => {
  const { collab, state } = makeCollab();
  const prior = {};
  Object.defineProperty(prior, 'keep', {
    configurable: true,
    enumerable: true,
    get() { throw new Error('keep getter boom'); },
  });
  state.artifact.payload = prior;
  let uploads = 0;
  const win = { PlexiAPI: { updateArtifact: async () => { uploads += 1; return {}; } } };
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'a throwing copy source must not reject into the flush');
  assert.equal(uploads, 0, 'nothing was uploaded');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(state.artifact.payload, prior, 'payload untouched');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: keep getter boom');
});

test('persistSnapshot stays dirty when the success payload setter throws', async () => {
  const { collab, state } = makeCollab();
  const stored = { keep: 1 };
  Object.defineProperty(state.artifact, 'payload', {
    configurable: true,
    get: () => stored,
    set() { throw new Error('setter boom'); },
  });
  let uploads = 0;
  const win = { PlexiAPI: { updateArtifact: async () => { uploads += 1; return {}; } } };
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(uploads, 1, 'the upload itself succeeded once');
  assert.equal(state.dirty, true, 'the failed assignment keeps the board dirty for retry');
  assert.equal(state.artifact.payload, stored, 'payload untouched');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: setter boom');
  assert.equal(toasts[0].kind, 'error');
});

test('persistSnapshot falls back to network error when the success payload setter throws hostile', async () => {
  const { collab, state } = makeCollab();
  const stored = { keep: 1 };
  Object.defineProperty(state.artifact, 'payload', {
    configurable: true,
    get: () => stored,
    set() { throw hostile(0, 'setter hostile'); },
  });
  let uploads = 0;
  const win = { PlexiAPI: { updateArtifact: async () => { uploads += 1; return {}; } } };
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'a hostile setter shape must not reject into the flush');
  assert.equal(uploads, 1, 'the upload itself succeeded once');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(state.artifact.payload, stored, 'payload untouched');
  assert.equal(toasts.length, 1, 'announced once with the fallback');
  assert.equal(toasts[0].message, 'Whiteboard save failed: network error');
});

// --- res.error double-read flips ----------------------------------------------

for (const [mood, second, expected] of [
  ['a different error object', () => ({ message: 'second-error' }), 'Whiteboard save failed: second-error'],
  ['a plain throw', () => { throw new Error('second-read plain'); }, 'Whiteboard save failed: second-read plain'],
  ['a level-0 hostile throw', () => { throw hostile(0, 'second hostile'); }, 'Whiteboard save failed: network error'],
  ['a level-1 hostile throw', () => { throw hostile(1, 'second level-1'); }, 'Whiteboard save failed: network error'],
  ['a string', () => 'second-string', 'Whiteboard save failed: error'],
]) {
  test(`persistSnapshot reads res.error twice and announces the second read (${mood})`, async () => {
    const { collab, state } = makeCollab();
    let reads = 0;
    let uploads = 0;
    const res = {};
    Object.defineProperty(res, 'error', {
      configurable: true,
      get() {
        reads += 1;
        return reads === 1 ? { message: 'first-error' } : second();
      },
    });
    const win = { PlexiAPI: { updateArtifact: async () => { uploads += 1; return res; } } };
    const toasts = workingToast(win);
    globalThis.window = win;
    const payloadBefore = state.artifact.payload;
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(reads, 2, `${mood}: condition read plus detail read`);
    assert.equal(uploads, 1, `${mood}: uploaded once`);
    assert.equal(state.dirty, true, `${mood}: stays dirty`);
    assert.equal(state.artifact.payload, payloadBefore, `${mood}: payload untouched`);
    assert.equal(toasts.length, 1, `${mood}: announced once`);
    assert.equal(toasts[0].message, expected);
    assert.equal(toasts[0].kind, 'error');
  });
}

test('persistSnapshot announces a TypeError when res.error turns null on the detail read', async () => {
  const { collab, state } = makeCollab();
  let reads = 0;
  const res = {};
  Object.defineProperty(res, 'error', {
    configurable: true,
    get() {
      reads += 1;
      return reads === 1 ? { message: 'first-error' } : null;
    },
  });
  const win = { PlexiAPI: { updateArtifact: async () => res } };
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'reading .message on a null second read must not reject into the flush');
  assert.equal(reads, 2, 'condition read plus detail read');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once via the outer catch');
  assert.match(toasts[0].message, /^Whiteboard save failed: .*reading 'message'/);
  assert.equal(toasts[0].kind, 'error');
});

test('persistSnapshot treats a first-read falsy res.error as success and never re-reads it', async () => {
  const { collab, state } = makeCollab();
  let reads = 0;
  const res = {};
  Object.defineProperty(res, 'error', {
    configurable: true,
    get() {
      reads += 1;
      return reads === 1 ? null : { message: 'never-announced' };
    },
  });
  const win = {};
  const toast = countingToast(win);
  win.PlexiAPI = { updateArtifact: async () => res };
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(reads, 1, 'the falsy condition short-circuits before any detail read');
  assert.equal(toast.reads, 0, 'success never touches the toast global');
  assert.equal(state.dirty, false, 'a falsy first-read error clears dirty');
  assert.equal(state.artifact.payload.board, JSON.stringify({ strokes: [] }),
    'the board payload is replaced');
});

test('persistSnapshot reads res.error twice and res.error.message once for one error result', async () => {
  const { collab, state } = makeCollab();
  let errorReads = 0;
  let messageReads = 0;
  const errorObj = {};
  Object.defineProperty(errorObj, 'message', {
    configurable: true,
    get() { messageReads += 1; return 'counted'; },
  });
  const res = {};
  Object.defineProperty(res, 'error', {
    configurable: true,
    get() { errorReads += 1; return errorObj; },
  });
  const win = { PlexiAPI: { updateArtifact: async () => res } };
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(errorReads, 2, 'the condition read and the detail read');
  assert.equal(messageReads, 1, 'the detail message is read exactly once');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: counted');
  assert.equal(state.dirty, true, 'stays dirty');
});

// --- window.PlexiAPI third-read flips -------------------------------------------

test('persistSnapshot invokes the third-read PlexiAPI, not the capability-check ones', async () => {
  const { collab, state } = makeCollab();
  const calls = [];
  const receivers = [];
  const mkApi = (id) => ({
    id,
    updateArtifact(...args) {
      calls.push(id);
      receivers.push(this.id);
      return Promise.resolve({});
    },
  });
  const apis = [mkApi('api1'), mkApi('api2'), mkApi('api3')];
  let reads = 0;
  const win = {};
  Object.defineProperty(win, 'PlexiAPI', {
    configurable: true,
    get() {
      reads += 1;
      return apis[Math.min(reads - 1, apis.length - 1)];
    },
  });
  const toast = countingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(reads, 3, 'typeof read, method read, and call read');
  assert.equal(calls.join(','), 'api3', 'only the call-read API is invoked');
  assert.equal(receivers.join(','), 'api3', 'invoked as a method of the third-read API');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toast.reads, 0, 'success never touches the toast global');
});

test('persistSnapshot announces a TypeError when window.PlexiAPI turns null on the method read', async () => {
  const { collab, state } = makeCollab();
  const calls = [];
  let reads = 0;
  const win = {};
  Object.defineProperty(win, 'PlexiAPI', {
    configurable: true,
    get() {
      reads += 1;
      return reads === 1
        ? { updateArtifact: async (...args) => { calls.push(args); return {}; } }
        : null;
    },
  });
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'reading .updateArtifact on a null second read must not reject into the flush');
  assert.equal(reads, 2, 'the typeof read and the method read');
  assert.equal(calls.length, 0, 'the first-read method is never invoked');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once');
  assert.match(toasts[0].message, /^Whiteboard save failed: .*updateArtifact/);
  assert.equal(toasts[0].kind, 'error');
});

for (const [mood, second] of [
  ['a string API', () => 'str-api'],
  ['a methodless API', () => ({})],
]) {
  test(`persistSnapshot capability-misses on ${mood} at the method read and never uploads`, async () => {
    const { collab, state } = makeCollab();
    const calls = [];
    let reads = 0;
    const win = {};
    Object.defineProperty(win, 'PlexiAPI', {
      configurable: true,
      get() {
        reads += 1;
        return reads === 1
          ? { updateArtifact: async (...args) => { calls.push(args); return {}; } }
          : second();
      },
    });
    const toast = countingToast(win);
    globalThis.window = win;
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(reads, 2, 'the typeof read and the method read');
    assert.equal(calls.length, 0, 'the first-read method is never invoked');
    assert.equal(toast.reads, 0, 'a capability miss never announces');
    assert.equal(state.dirty, false, 'a capability miss clears dirty like a plain miss');
  });
}

// --- Outer-catch detail coercion --------------------------------------------------

for (const [mood, message, expected] of [
  ['numeric message', 42, 'Whiteboard save failed: 42'],
  ['toString message', { toString: () => 'outer-objmsg' }, 'Whiteboard save failed: outer-objmsg'],
  ['empty-string message', '', 'Whiteboard save failed: network error'],
]) {
  test(`persistSnapshot coerces an outer-catch ${mood} into the announcement`, async () => {
    const { collab, state } = makeCollab();
    const win = {};
    installThrowingAccessor(win, 'PlexiAPI', { message });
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
  ['Symbol message', Symbol('detail')],
  ['throwing-toString message', { toString() { throw new Error('toString boom'); } }],
]) {
  test(`persistSnapshot survives an outer-catch ${mood} without announcing`, async () => {
    const { collab, state } = makeCollab();
    const win = {};
    installThrowingAccessor(win, 'PlexiAPI', { message });
    const toasts = workingToast(win);
    globalThis.window = win;
    const { warns, restore } = captureWarns();
    try {
      await assert.doesNotReject(() => collab.persistSnapshot(),
        `${mood}: stringifying the outer detail must not reject into the flush`);
      assert.equal(toasts.length, 0, `${mood}: the announcement never reaches the toast`);
      assert.equal(state.dirty, true, `${mood}: stays dirty`);
      assert.equal(warns.length, 0, `${mood}: persistSnapshot never warns`);
    } finally {
      restore();
    }
  });
}

test('persistSnapshot announces the network fallback when the PlexiAPI accessor throws null', async () => {
  const { collab, state } = makeCollab();
  const win = {};
  installThrowingAccessor(win, 'PlexiAPI', null);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: network error');
  assert.equal(toasts[0].kind, 'error');
  assert.equal(state.dirty, true, 'stays dirty');
});

// --- res.error.message coercion -----------------------------------------------------

for (const [mood, message, expected] of [
  ['numeric message', 42, 'Whiteboard save failed: 42'],
  ['toString message', { toString: () => 'err-objmsg' }, 'Whiteboard save failed: err-objmsg'],
]) {
  test(`persistSnapshot coerces a res.error ${mood} into the announcement`, async () => {
    const { collab, state } = makeCollab();
    const win = { PlexiAPI: { updateArtifact: async () => ({ error: { message } }) } };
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
  ['Symbol message', Symbol('detail')],
  ['throwing-toString message', { toString() { throw new Error('toString boom'); } }],
]) {
  test(`persistSnapshot survives a res.error ${mood} without announcing`, async () => {
    const { collab, state } = makeCollab();
    const win = { PlexiAPI: { updateArtifact: async () => ({ error: { message } }) } };
    const toasts = workingToast(win);
    globalThis.window = win;
    const { warns, restore } = captureWarns();
    try {
      await assert.doesNotReject(() => collab.persistSnapshot(),
        `${mood}: stringifying the error detail must not reject into the flush`);
      assert.equal(toasts.length, 0, `${mood}: the announcement never reaches the toast`);
      assert.equal(state.dirty, true, `${mood}: stays dirty`);
      assert.equal(warns.length, 0, `${mood}: persistSnapshot never warns`);
    } finally {
      restore();
    }
  });
}

// --- Deeper hostile chains ------------------------------------------------------------

test('persistSnapshot survives a transport rejection carrying a level-2 hostile shape', async () => {
  const { collab, state } = makeCollab();
  let uploads = 0;
  const win = {
    PlexiAPI: {
      updateArtifact: async () => { uploads += 1; throw hostile(2, 'level-2 transport'); },
    },
  };
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'the third unwrapping level must still fall back at the outer catch');
  assert.equal(uploads, 1, 'uploaded once');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once with the fallback');
  assert.equal(toasts[0].message, 'Whiteboard save failed: network error');
  assert.equal(toasts[0].kind, 'error');
});

test('persistSnapshot survives a res.error.message getter throwing a level-1 hostile shape', async () => {
  const { collab, state } = makeCollab();
  const errorObj = {};
  Object.defineProperty(errorObj, 'message', {
    configurable: true,
    get() { throw hostile(1, 'level-1 error.message'); },
  });
  const win = { PlexiAPI: { updateArtifact: async () => ({ error: errorObj }) } };
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'the extra unwrapping level must still fall back at the outer catch');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once with the fallback');
  assert.equal(toasts[0].message, 'Whiteboard save failed: network error');
  assert.equal(toasts[0].kind, 'error');
});

// --- Primitive results and serialize return values ---------------------------------------

for (const [mood, res] of [
  ['string result', 'ok-string'],
  ['numeric result', 42],
  ['true result', true],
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
    assert.equal(state.dirty, false, `${mood}: clears dirty`);
    assert.equal(state.artifact.payload.board, JSON.stringify({ strokes: [] }),
      `${mood}: the board payload is replaced`);
  });
}

for (const [mood, errorValue] of [
  ['numeric error', 42],
  ['true error', true],
]) {
  test(`persistSnapshot announces the error fallback for a ${mood} result`, async () => {
    const { collab, state } = makeCollab();
    const win = { PlexiAPI: { updateArtifact: async () => ({ error: errorValue }) } };
    const toasts = workingToast(win);
    globalThis.window = win;
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(toasts.length, 1, `${mood}: announced once`);
    assert.equal(toasts[0].message, 'Whiteboard save failed: error');
    assert.equal(toasts[0].kind, 'error');
    assert.equal(state.dirty, true, `${mood}: stays dirty`);
  });
}

for (const [mood, boardData] of [
  ['null', null],
  ['undefined', undefined],
  ['zero', 0],
  ['false', false],
]) {
  test(`persistSnapshot bails on a ${mood} serializeBoard result without reading window globals`, async () => {
    let serializes = 0;
    const { collab, state } = makeCollab(() => { serializes += 1; return boardData; });
    const win = {};
    installThrowingAccessor(win, 'PlexiAPI', new Error('PlexiAPI accessor boom'));
    const toasts = workingToast(win);
    globalThis.window = win;
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(serializes, 1, `${mood}: serialized once before the bail-out`);
    assert.equal(toasts.length, 0, `${mood}: a falsy board never announces`);
    assert.equal(state.dirty, true, `${mood}: no board data leaves the snapshot pending`);
  });
}

test('persistSnapshot uploads a non-string truthy serializeBoard result as-is', async () => {
  const { collab, state } = makeCollab(() => 42);
  const seen = [];
  const win = {
    PlexiAPI: {
      updateArtifact: async (artifactId, body) => { seen.push(body); return {}; },
    },
  };
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(seen.length, 1, 'uploaded once');
  assert.equal(seen[0].payload.board, 42, 'the board value reaches the payload unchanged');
  assert.equal(state.artifact.payload.board, 42, 'the assigned payload carries the same board value');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toasts.length, 0, 'success never announces');
});
