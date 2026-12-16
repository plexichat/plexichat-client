// Serialize / prior-payload-copy fault pins for persistSnapshot in
// src/js/whiteboard/collab.js, extending
// whiteboard-collab-snapshot-hostile-detail.test.mjs.
//
// That file pinned the first-order cases after serializeBoard and the
// Object.assign payload copy moved inside persistSnapshot's guarded
// try (plain serialize / payload-getter / enumerable-key throws,
// level-0/1 hostile shapes). Still unpinned there, and covered here:
//   - deeper / primitive serialize throws (level-2 hostile, thrown
//     string / null / Symbol, numeric and toString-object messages,
//     Symbol and throwing-toString messages that never reach a toast);
//   - a serialize or copy failure whose announcement itself fails
//     (throwing toast, throwing showToast accessor, missing or
//     non-function showToast) still staying dirty without rejecting;
//   - ordering and read counts (a serialize throw never reads
//     artifact.payload; a successful copy reads it and each enumerable
//     key getter exactly once), a failing second enumerable key, a
//     throwing enumerable Symbol key, and level-0/1 hostile enumerable
//     key getters during Object.assign;
//   - copy semantics that must NOT fail (a non-enumerable throwing
//     getter and an inherited enumerable throwing getter are both
//     skipped by Object.assign, so the upload proceeds);
//   - recovery on the next flush (dirty retention lets a retry after
//     a serialize throw or a copy throw upload and clear dirty).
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

// Level 0's `message` getter throws a plain Error(msg); level n>0
// throws a level n-1 shape.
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

function countingUploads(win) {
  const counter = { uploads: 0, bodies: [] };
  win.PlexiAPI = {
    updateArtifact: async (artifactId, body) => {
      counter.uploads += 1;
      counter.bodies.push(body);
      return {};
    },
  };
  return counter;
}

// --- Serialize throws: deeper and primitive shapes ---------------------------

test('persistSnapshot falls back to network error for a level-2 hostile serializeBoard throw', async () => {
  const { collab, state } = makeCollab(() => { throw hostile(2, 'serialize level-2'); });
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'a level-2 hostile serialize shape must not reject into the flush');
  assert.equal(uploads.uploads, 0, 'nothing was uploaded');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once with the fallback');
  assert.equal(toasts[0].message, 'Whiteboard save failed: network error');
  assert.equal(toasts[0].kind, 'error');
});

for (const [mood, thrown] of [
  ['a thrown string', 'serialize string boom'],
  ['a thrown null', null],
  ['a thrown Symbol', Symbol('serialize')],
  ['a thrown number', 42],
]) {
  test(`persistSnapshot falls back to network error for ${mood} from serializeBoard`, async () => {
    const { collab, state } = makeCollab(() => { throw thrown; });
    const win = {};
    const uploads = countingUploads(win);
    const toasts = workingToast(win);
    globalThis.window = win;
    await assert.doesNotReject(() => collab.persistSnapshot(),
      `${mood}: must not reject into the void-called flush`);
    assert.equal(uploads.uploads, 0, `${mood}: nothing was uploaded`);
    assert.equal(state.dirty, true, `${mood}: stays dirty`);
    assert.equal(toasts.length, 1, `${mood}: announced once with the fallback`);
    assert.equal(toasts[0].message, 'Whiteboard save failed: network error');
    assert.equal(toasts[0].kind, 'error');
  });
}

for (const [mood, message, expected] of [
  ['numeric message', 42, 'Whiteboard save failed: 42'],
  ['toString message', { toString: () => 'serialize-objmsg' }, 'Whiteboard save failed: serialize-objmsg'],
]) {
  test(`persistSnapshot coerces a serializeBoard throw with a ${mood}`, async () => {
    const { collab, state } = makeCollab(() => { throw { message }; });
    const win = {};
    const uploads = countingUploads(win);
    const toasts = workingToast(win);
    globalThis.window = win;
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads.uploads, 0, `${mood}: nothing was uploaded`);
    assert.equal(toasts.length, 1, `${mood}: announced once`);
    assert.equal(toasts[0].message, expected);
    assert.equal(state.dirty, true, `${mood}: stays dirty`);
  });
}

for (const [mood, message] of [
  ['Symbol message', Symbol('serialize-detail')],
  ['throwing-toString message', { toString() { throw new Error('toString boom'); } }],
]) {
  test(`persistSnapshot survives a serializeBoard throw with a ${mood} without announcing`, async () => {
    const { collab, state } = makeCollab(() => { throw { message }; });
    const win = {};
    const uploads = countingUploads(win);
    const toasts = workingToast(win);
    globalThis.window = win;
    const { warns, restore } = captureWarns();
    try {
      await assert.doesNotReject(() => collab.persistSnapshot(),
        `${mood}: stringifying the serialize detail must not reject into the flush`);
      assert.equal(uploads.uploads, 0, `${mood}: nothing was uploaded`);
      assert.equal(toasts.length, 0, `${mood}: the announcement never reaches the toast`);
      assert.equal(state.dirty, true, `${mood}: stays dirty`);
      assert.equal(warns.length, 0, `${mood}: persistSnapshot never warns`);
    } finally {
      restore();
    }
  });
}

test('persistSnapshot never reads artifact.payload when serializeBoard throws', async () => {
  let payloadReads = 0;
  const { collab, state } = makeCollab(() => { throw new Error('serialize first'); });
  Object.defineProperty(state.artifact, 'payload', {
    configurable: true,
    get() { payloadReads += 1; return { keep: 1 }; },
  });
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(payloadReads, 0, 'serialize runs before the payload copy and short-circuits it');
  assert.equal(uploads.uploads, 0, 'nothing was uploaded');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: serialize first');
});

// --- Serialize/copy failures whose announcement itself fails -------------------

test('persistSnapshot stays dirty and does not reject when the toast throws for a serialize failure', async () => {
  const { collab, state } = makeCollab(() => { throw new Error('serialize before toast'); });
  let toastCalls = 0;
  const win = {
    showToast() { toastCalls += 1; throw new Error('toast boom'); },
  };
  const uploads = countingUploads(win);
  globalThis.window = win;
  const { warns, restore } = captureWarns();
  try {
    await assert.doesNotReject(() => collab.persistSnapshot(),
      'a throwing toast must not reject into the void-called flush');
    assert.equal(toastCalls, 1, 'the toast was attempted once');
    assert.equal(uploads.uploads, 0, 'nothing was uploaded');
    assert.equal(state.dirty, true, 'stays dirty for a retry');
    assert.equal(warns.length, 0, 'persistSnapshot never warns');
  } finally {
    restore();
  }
});

test('persistSnapshot stays dirty and does not reject when the showToast accessor throws for a serialize failure', async () => {
  const { collab, state } = makeCollab(() => { throw new Error('serialize before accessor'); });
  const win = {};
  const uploads = countingUploads(win);
  Object.defineProperty(win, 'showToast', {
    configurable: true,
    get() { throw new Error('showToast accessor boom'); },
  });
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'a throwing showToast accessor must not reject into the flush');
  assert.equal(uploads.uploads, 0, 'nothing was uploaded');
  assert.equal(state.dirty, true, 'stays dirty for a retry');
});

for (const [mood, install] of [
  ['missing', (win) => {}],
  ['non-function', (win) => { win.showToast = 42; }],
]) {
  test(`persistSnapshot stays dirty without announcing a serialize failure when showToast is ${mood}`, async () => {
    const { collab, state } = makeCollab(() => { throw new Error('serialize quiet'); });
    const win = {};
    install(win);
    const uploads = countingUploads(win);
    globalThis.window = win;
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads.uploads, 0, `${mood}: nothing was uploaded`);
    assert.equal(state.dirty, true, `${mood}: stays dirty`);
  });
}

test('persistSnapshot stays dirty and does not reject when the toast throws for a payload-copy failure', async () => {
  const { collab, state } = makeCollab();
  const prior = {};
  Object.defineProperty(prior, 'keep', {
    configurable: true,
    enumerable: true,
    get() { throw new Error('copy before toast'); },
  });
  state.artifact.payload = prior;
  let toastCalls = 0;
  const win = {
    showToast() { toastCalls += 1; throw new Error('toast boom'); },
  };
  const uploads = countingUploads(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'a throwing toast on the copy path must not reject into the flush');
  assert.equal(toastCalls, 1, 'the toast was attempted once');
  assert.equal(uploads.uploads, 0, 'nothing was uploaded');
  assert.equal(state.artifact.payload, prior, 'payload untouched');
  assert.equal(state.dirty, true, 'stays dirty for a retry');
});

// --- Payload getter and Object.assign copy faults ------------------------------

test('persistSnapshot falls back to network error for a level-1 hostile artifact.payload getter', async () => {
  const { collab, state } = makeCollab();
  Object.defineProperty(state.artifact, 'payload', {
    configurable: true,
    get() { throw hostile(1, 'payload level-1'); },
  });
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'a level-1 hostile payload getter must not reject into the flush');
  assert.equal(uploads.uploads, 0, 'nothing was uploaded');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once with the fallback');
  assert.equal(toasts[0].message, 'Whiteboard save failed: network error');
});

test('persistSnapshot reads artifact.payload exactly once for the copy', async () => {
  let payloadReads = 0;
  let storedPayload = { keep: 1 };
  const { collab, state } = makeCollab();
  Object.defineProperty(state.artifact, 'payload', {
    configurable: true,
    get() { payloadReads += 1; return storedPayload; },
    set(value) { storedPayload = value; },
  });
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  // One read for the copy source; the success assignment goes through
  // the setter and does not re-read the getter.
  assert.equal(payloadReads, 1, 'the payload getter is read once');
  assert.equal(uploads.uploads, 1, 'uploaded once');
  assert.equal(uploads.bodies[0].payload.keep, 1, 'the prior key was copied');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toasts.length, 0, 'success never announces');
});

for (const [level, mood] of [[0, 'level-0 hostile'], [1, 'level-1 hostile']]) {
  test(`persistSnapshot falls back to network error for a ${mood} enumerable payload key getter during the copy`, async () => {
    const { collab, state } = makeCollab();
    const prior = {};
    Object.defineProperty(prior, 'keep', {
      configurable: true,
      enumerable: true,
      get() { throw hostile(level, 'copy hostile'); },
    });
    state.artifact.payload = prior;
    const win = {};
    const uploads = countingUploads(win);
    const toasts = workingToast(win);
    globalThis.window = win;
    await assert.doesNotReject(() => collab.persistSnapshot(),
      `${mood}: a hostile copy source must not reject into the flush`);
    assert.equal(uploads.uploads, 0, `${mood}: nothing was uploaded`);
    assert.equal(state.artifact.payload, prior, `${mood}: payload untouched`);
    assert.equal(state.dirty, true, `${mood}: stays dirty`);
    assert.equal(toasts.length, 1, `${mood}: announced once with the fallback`);
    assert.equal(toasts[0].message, 'Whiteboard save failed: network error');
  });
}

test('persistSnapshot announces a throwing enumerable Symbol payload key during the copy', async () => {
  const { collab, state } = makeCollab();
  const sym = Symbol('payload-key');
  const prior = { keep: 1 };
  Object.defineProperty(prior, sym, {
    configurable: true,
    enumerable: true,
    get() { throw new Error('symbol key boom'); },
  });
  state.artifact.payload = prior;
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'a throwing Symbol-key copy source must not reject into the flush');
  assert.equal(uploads.uploads, 0, 'nothing was uploaded');
  assert.equal(state.artifact.payload, prior, 'payload untouched');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: symbol key boom');
});

test('persistSnapshot uploads nothing when the second enumerable payload key throws during the copy', async () => {
  const { collab, state } = makeCollab();
  let firstReads = 0;
  const prior = {};
  Object.defineProperty(prior, 'first', {
    configurable: true,
    enumerable: true,
    get() { firstReads += 1; return 'first-value'; },
  });
  Object.defineProperty(prior, 'second', {
    configurable: true,
    enumerable: true,
    get() { throw new Error('second key boom'); },
  });
  state.artifact.payload = prior;
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(firstReads, 1, 'the first key was read once before the copy failed');
  assert.equal(uploads.uploads, 0, 'the partially copied payload never uploads');
  assert.equal(state.artifact.payload, prior, 'payload untouched');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: second key boom');
});

test('persistSnapshot skips a non-enumerable throwing payload key and uploads', async () => {
  const { collab, state } = makeCollab();
  let badReads = 0;
  const prior = { keep: 1 };
  Object.defineProperty(prior, 'bad', {
    configurable: true,
    enumerable: false,
    get() { badReads += 1; throw new Error('non-enumerable boom'); },
  });
  state.artifact.payload = prior;
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(badReads, 0, 'Object.assign never reads a non-enumerable key');
  assert.equal(uploads.uploads, 1, 'the skipped key does not block the upload');
  assert.equal(uploads.bodies[0].payload.keep, 1, 'the enumerable key was copied');
  assert.equal('bad' in uploads.bodies[0].payload, false, 'the non-enumerable key is absent');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toasts.length, 0, 'success never announces');
});

test('persistSnapshot skips an inherited enumerable throwing payload key and uploads', async () => {
  const { collab, state } = makeCollab();
  let protoReads = 0;
  const proto = {};
  Object.defineProperty(proto, 'inherited', {
    configurable: true,
    enumerable: true,
    get() { protoReads += 1; throw new Error('inherited boom'); },
  });
  const prior = Object.create(proto);
  prior.keep = 1;
  state.artifact.payload = prior;
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(protoReads, 0, 'Object.assign copies own keys only');
  assert.equal(uploads.uploads, 1, 'the inherited key does not block the upload');
  assert.equal(uploads.bodies[0].payload.keep, 1, 'the own key was copied');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toasts.length, 0, 'success never announces');
});

// --- Recovery on the next flush -------------------------------------------------

test('persistSnapshot uploads and clears dirty on a retry after serializeBoard throws once', async () => {
  let serializes = 0;
  const { collab, state } = makeCollab(() => {
    serializes += 1;
    if (serializes === 1) throw new Error('first serialize boom');
    return JSON.stringify({ strokes: [] });
  });
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(state.dirty, true, 'the failed flush stays dirty');
  assert.equal(uploads.uploads, 0, 'the failed flush uploaded nothing');
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(serializes, 2, 'the retry serialized again');
  assert.equal(uploads.uploads, 1, 'the retry uploaded once');
  assert.equal(state.dirty, false, 'the retry clears dirty');
  assert.equal(state.artifact.payload.board, JSON.stringify({ strokes: [] }),
    'the retry payload carries the board');
  assert.equal(toasts.length, 1, 'only the failed flush announced');
  assert.equal(toasts[0].message, 'Whiteboard save failed: first serialize boom');
});

test('persistSnapshot uploads and clears dirty on a retry after a payload-copy key throws once', async () => {
  const { collab, state } = makeCollab();
  let shouldThrow = true;
  let keyReads = 0;
  const prior = {};
  Object.defineProperty(prior, 'keep', {
    configurable: true,
    enumerable: true,
    get() {
      keyReads += 1;
      if (shouldThrow) throw new Error('first copy boom');
      return 5;
    },
  });
  state.artifact.payload = prior;
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(state.dirty, true, 'the failed flush stays dirty');
  assert.equal(state.artifact.payload, prior, 'the failed flush leaves the payload untouched');
  assert.equal(uploads.uploads, 0, 'the failed flush uploaded nothing');
  shouldThrow = false;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(keyReads, 2, 'the key getter ran once per flush');
  assert.equal(uploads.uploads, 1, 'the retry uploaded once');
  assert.equal(uploads.bodies[0].payload.keep, 5, 'the retry copied the now-readable key');
  assert.equal(state.dirty, false, 'the retry clears dirty');
  assert.equal(toasts.length, 1, 'only the failed flush announced');
  assert.equal(toasts[0].message, 'Whiteboard save failed: first copy boom');
});
