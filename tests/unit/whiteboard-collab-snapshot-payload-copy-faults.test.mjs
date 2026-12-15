// Second-order serialize / prior-payload-copy fault pins for
// persistSnapshot in src/js/whiteboard/collab.js, extending
// whiteboard-collab-snapshot-serialize-payload-faults.test.mjs (the
// first-order serialize-throw / payload-getter / enumerable-key
// matrix). Still unpinned there, and covered here:
//   - the ctx.serializeBoard delegate itself (its property getter
//     throwing plainly, hostilely, or null, and flips to a
//     non-function) failing inside the guarded try before any
//     payload read;
//   - serialize call shape and ordering: exactly one argument (the
//     state.artifact identity), a payload replaced by serializeBoard
//     being the copy source (the copy reads after serialize), and
//     two consecutive serialize failures announcing twice before a
//     clean retry;
//   - empty-string / NaN serialize results bailing without ever
//     reading artifact.payload;
//   - a truthy boardData object carrying throwing getters reaching
//     the upload unread (the copy stores the value, never reads it);
//   - Proxy prior payloads (ownKeys / descriptor / get traps
//     throwing, and a working proxy read exactly once per key);
//   - truthy primitive and array prior payloads copying per
//     Object.assign semantics, an own prior `board` key being read
//     and then overwritten, the prior object staying unmutated on
//     success, and an own `__proto__` key not polluting
//     Object.prototype;
//   - state.artifact accessor flips across the three reads
//     (serialize argument, copy source, success assignment), a null
//     artifact, and falsy prior payloads falling back to `{}`.
// Scalar assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';

const { createCollab } = await import('../../src/js/whiteboard/collab.js');

const BOARD = JSON.stringify({ strokes: [] });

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
  const ctx = {
    MODAL_ID: 'wb',
    SNAPSHOT_INTERVAL_MS: 1000,
    CURSOR_THROTTLE_MS: 16,
    MAX_CURSORS_AGE_MS: 60000,
    state,
    $: () => null,
    currentUserId: () => 'me',
    currentUserName: () => 'Me',
    colorForPeer: () => '#fff',
    serializeBoard: serializeBoard || (() => BOARD),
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
  };
  const collab = createCollab(ctx);
  return { collab, state, ctx };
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

// Install a counting payload getter/setter on state.artifact; returns
// the counter. The stored value starts as `initial`.
function countingPayload(state, initial) {
  const counter = { reads: 0, stored: initial };
  Object.defineProperty(state.artifact, 'payload', {
    configurable: true,
    get() { counter.reads += 1; return counter.stored; },
    set(value) { counter.stored = value; },
  });
  return counter;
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

// --- ctx.serializeBoard delegate faults ---------------------------------------

test('persistSnapshot announces a throwing serializeBoard delegate getter and never reads the payload', async () => {
  const { collab, state, ctx } = makeCollab(() => BOARD);
  const counter = countingPayload(state, { keep: 1 });
  Object.defineProperty(ctx, 'serializeBoard', {
    configurable: true,
    get() { throw new Error('delegate getter boom'); },
  });
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'a throwing delegate getter must not reject into the flush');
  assert.equal(counter.reads, 0, 'the payload copy never ran');
  assert.equal(uploads.uploads, 0, 'nothing was uploaded');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: delegate getter boom');
  assert.equal(toasts[0].kind, 'error');
});

for (const [mood, value] of [
  ['a number', 42],
  ['null', null],
  ['undefined', undefined],
]) {
  test(`persistSnapshot announces a TypeError when serializeBoard flips to ${mood} and never reads the payload`, async () => {
    const { collab, state, ctx } = makeCollab(() => BOARD);
    const counter = countingPayload(state, { keep: 1 });
    ctx.serializeBoard = value;
    const win = {};
    const uploads = countingUploads(win);
    const toasts = workingToast(win);
    globalThis.window = win;
    await assert.doesNotReject(() => collab.persistSnapshot(),
      `${mood}: calling a non-function delegate must not reject into the flush`);
    assert.equal(counter.reads, 0, `${mood}: the payload copy never ran`);
    assert.equal(uploads.uploads, 0, `${mood}: nothing was uploaded`);
    assert.equal(state.dirty, true, `${mood}: stays dirty`);
    assert.equal(toasts.length, 1, `${mood}: announced once`);
    assert.equal(toasts[0].message.startsWith('Whiteboard save failed: '), true,
      `${mood}: the announcement carries the failure prefix`);
    assert.equal(toasts[0].message.includes('is not a function'), true,
      `${mood}: the announcement names the non-function call`);
  });
}

for (const [mood, thrown] of [
  ['a level-1 hostile shape', hostile(1, 'delegate hostile')],
  ['null', null],
]) {
  test(`persistSnapshot falls back to network error for a delegate getter throwing ${mood}`, async () => {
    const { collab, state, ctx } = makeCollab(() => BOARD);
    const counter = countingPayload(state, { keep: 1 });
    Object.defineProperty(ctx, 'serializeBoard', {
      configurable: true,
      get() { throw thrown; },
    });
    const win = {};
    const uploads = countingUploads(win);
    const toasts = workingToast(win);
    globalThis.window = win;
    await assert.doesNotReject(() => collab.persistSnapshot(),
      `${mood}: a hostile delegate throw must not reject into the flush`);
    assert.equal(counter.reads, 0, `${mood}: the payload copy never ran`);
    assert.equal(uploads.uploads, 0, `${mood}: nothing was uploaded`);
    assert.equal(state.dirty, true, `${mood}: stays dirty`);
    assert.equal(toasts.length, 1, `${mood}: announced once with the fallback`);
    assert.equal(toasts[0].message, 'Whiteboard save failed: network error');
  });
}

// --- Serialize call shape and ordering -----------------------------------------

test('persistSnapshot calls serializeBoard once with exactly the state.artifact', async () => {
  const seen = [];
  const { collab, state } = makeCollab((...args) => { seen.push(args); return BOARD; });
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(seen.length, 1, 'serializeBoard ran once');
  assert.equal(seen[0].length, 1, 'exactly one argument');
  assert.equal(seen[0][0], state.artifact, 'the argument is the artifact identity');
  assert.equal(uploads.uploads, 1, 'uploaded once');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toasts.length, 0, 'success never announces');
});

test('persistSnapshot copies the payload serializeBoard replaced during the call', async () => {
  let liveState = null;
  const { collab, state } = makeCollab(() => {
    liveState.artifact.payload = { keep: 2, fresh: true };
    return BOARD;
  });
  liveState = state;
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(uploads.uploads, 1, 'uploaded once');
  assert.equal(uploads.bodies[0].payload.keep, 2, 'the replaced payload is the copy source');
  assert.equal(uploads.bodies[0].payload.fresh, true, 'the replaced key was copied');
  assert.equal(uploads.bodies[0].payload.board, BOARD, 'the board was added after the copy');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toasts.length, 0, 'success never announces');
});

test('persistSnapshot announces two consecutive serialize failures before a clean retry', async () => {
  let attempts = 0;
  const { collab, state } = makeCollab(() => {
    attempts += 1;
    if (attempts === 1) throw new Error('serialize boom one');
    if (attempts === 2) throw new Error('serialize boom two');
    return BOARD;
  });
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(state.dirty, true, 'the first failure stays dirty');
  assert.equal(uploads.uploads, 0, 'the first failure uploaded nothing');
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(state.dirty, true, 'the second failure stays dirty');
  assert.equal(uploads.uploads, 0, 'the second failure uploaded nothing');
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(attempts, 3, 'serialize ran once per flush');
  assert.equal(uploads.uploads, 1, 'the retry uploaded once');
  assert.equal(state.dirty, false, 'the retry clears dirty');
  assert.equal(toasts.length, 2, 'only the two failures announced');
  assert.equal(toasts[0].message, 'Whiteboard save failed: serialize boom one');
  assert.equal(toasts[1].message, 'Whiteboard save failed: serialize boom two');
});

// --- Falsy serialize results and the payload read -------------------------------

for (const [mood, boardData] of [
  ['an empty string', ''],
  ['NaN', NaN],
]) {
  test(`persistSnapshot bails on ${mood} from serializeBoard without reading artifact.payload`, async () => {
    const { collab, state } = makeCollab(() => boardData);
    const counter = countingPayload(state, { keep: 1 });
    const win = {};
    const uploads = countingUploads(win);
    const toasts = workingToast(win);
    globalThis.window = win;
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(counter.reads, 0, `${mood}: the copy never ran after the bail-out`);
    assert.equal(uploads.uploads, 0, `${mood}: nothing was uploaded`);
    assert.equal(state.dirty, true, `${mood}: stays dirty for a later flush`);
    assert.equal(toasts.length, 0, `${mood}: a falsy board never announces`);
  });
}

test('persistSnapshot uploads a boardData object with throwing getters without reading it', async () => {
  let getterReads = 0;
  const boardData = {};
  Object.defineProperty(boardData, 'unread', {
    configurable: true,
    enumerable: true,
    get() { getterReads += 1; throw new Error('board getter boom'); },
  });
  const { collab, state } = makeCollab(() => boardData);
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'storing boardData must not read its getters');
  assert.equal(getterReads, 0, 'the board value was never read during copy or upload');
  assert.equal(uploads.uploads, 1, 'uploaded once');
  assert.equal(uploads.bodies[0].payload.board, boardData, 'the board reaches the body by identity');
  assert.equal(state.artifact.payload.board, boardData, 'the assigned payload carries it by identity');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toasts.length, 0, 'success never announces');
});

// --- Proxy prior payloads --------------------------------------------------------

test('persistSnapshot announces a Proxy payload whose ownKeys trap throws during the copy', async () => {
  const { collab, state } = makeCollab();
  const prior = new Proxy({ keep: 1 }, {
    ownKeys() { throw new Error('proxy ownKeys boom'); },
  });
  state.artifact.payload = prior;
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'a throwing ownKeys trap must not reject into the flush');
  assert.equal(uploads.uploads, 0, 'nothing was uploaded');
  assert.equal(state.artifact.payload, prior, 'payload untouched');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: proxy ownKeys boom');
});

test('persistSnapshot announces a Proxy payload whose descriptor trap throws during the copy', async () => {
  const { collab, state } = makeCollab();
  const prior = new Proxy({ keep: 1 }, {
    getOwnPropertyDescriptor() { throw new Error('proxy descriptor boom'); },
  });
  state.artifact.payload = prior;
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'a throwing descriptor trap must not reject into the flush');
  assert.equal(uploads.uploads, 0, 'nothing was uploaded');
  assert.equal(state.artifact.payload, prior, 'payload untouched');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: proxy descriptor boom');
});

test('persistSnapshot announces a Proxy payload whose get trap throws during the copy', async () => {
  const { collab, state } = makeCollab();
  const prior = new Proxy({ keep: 1 }, {
    get(target, prop, receiver) {
      if (prop === 'keep') throw new Error('proxy get boom');
      return Reflect.get(target, prop, receiver);
    },
  });
  state.artifact.payload = prior;
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'a throwing get trap must not reject into the flush');
  assert.equal(uploads.uploads, 0, 'nothing was uploaded');
  assert.equal(state.artifact.payload, prior, 'payload untouched');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: proxy get boom');
});

test('persistSnapshot reads each key of a working Proxy payload exactly once', async () => {
  let keepReads = 0;
  const { collab, state } = makeCollab();
  const prior = new Proxy({ keep: 5 }, {
    get(target, prop, receiver) {
      if (prop === 'keep') keepReads += 1;
      return Reflect.get(target, prop, receiver);
    },
  });
  state.artifact.payload = prior;
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(keepReads, 1, 'the copy read the key once');
  assert.equal(uploads.uploads, 1, 'uploaded once');
  assert.equal(uploads.bodies[0].payload.keep, 5, 'the proxy value was copied');
  assert.equal(state.artifact.payload, uploads.bodies[0].payload, 'the fresh copy replaced the proxy');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toasts.length, 0, 'success never announces');
});

test('persistSnapshot uploads and clears dirty on a retry after a Proxy ownKeys trap throws once', async () => {
  let shouldThrow = true;
  const { collab, state } = makeCollab();
  const prior = new Proxy({ keep: 3 }, {
    ownKeys(target) {
      if (shouldThrow) throw new Error('first ownKeys boom');
      return Reflect.ownKeys(target);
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
  assert.equal(uploads.uploads, 1, 'the retry uploaded once');
  assert.equal(uploads.bodies[0].payload.keep, 3, 'the retry copied the proxy key');
  assert.equal(state.dirty, false, 'the retry clears dirty');
  assert.equal(toasts.length, 1, 'only the failed flush announced');
  assert.equal(toasts[0].message, 'Whiteboard save failed: first ownKeys boom');
});

// --- Primitive, array, and falsy prior payloads ----------------------------------

test('persistSnapshot copies string indices from a string prior payload', async () => {
  const { collab, state } = makeCollab();
  state.artifact.payload = 'ab';
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(uploads.uploads, 1, 'uploaded once');
  assert.equal(uploads.bodies[0].payload[0], 'a', 'index 0 was copied');
  assert.equal(uploads.bodies[0].payload[1], 'b', 'index 1 was copied');
  assert.equal(uploads.bodies[0].payload.board, BOARD, 'the board was added');
  assert.equal(typeof state.artifact.payload, 'object', 'the assigned payload is the fresh object');
  assert.equal(state.artifact.payload, uploads.bodies[0].payload, 'the fresh copy was assigned');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toasts.length, 0, 'success never announces');
});

test('persistSnapshot copies array indices into a plain-object payload', async () => {
  const { collab, state } = makeCollab();
  state.artifact.payload = ['x', 'y'];
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(uploads.uploads, 1, 'uploaded once');
  assert.equal(uploads.bodies[0].payload[0], 'x', 'index 0 was copied');
  assert.equal(uploads.bodies[0].payload[1], 'y', 'index 1 was copied');
  assert.equal(uploads.bodies[0].payload.board, BOARD, 'the board was added');
  assert.equal(Array.isArray(uploads.bodies[0].payload), false, 'the target is a plain object');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toasts.length, 0, 'success never announces');
});

for (const [mood, prior] of [
  ['a number', 42],
  ['a boolean', true],
]) {
  test(`persistSnapshot uploads only the board for ${mood} prior payload`, async () => {
    const { collab, state } = makeCollab();
    state.artifact.payload = prior;
    const win = {};
    const uploads = countingUploads(win);
    const toasts = workingToast(win);
    globalThis.window = win;
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads.uploads, 1, `${mood}: uploaded once`);
    assert.equal(Object.keys(uploads.bodies[0].payload).length, 1, `${mood}: only one key copied`);
    assert.equal(Object.keys(uploads.bodies[0].payload)[0], 'board', `${mood}: the only key is board`);
    assert.equal(uploads.bodies[0].payload.board, BOARD, `${mood}: the board was added`);
    assert.equal(state.dirty, false, `${mood}: success clears dirty`);
    assert.equal(toasts.length, 0, `${mood}: success never announces`);
  });
}

for (const [mood, prior] of [
  ['null', null],
  ['undefined', undefined],
]) {
  test(`persistSnapshot uploads only the board for a ${mood} prior payload`, async () => {
    const { collab, state } = makeCollab();
    state.artifact.payload = prior;
    const win = {};
    const uploads = countingUploads(win);
    const toasts = workingToast(win);
    globalThis.window = win;
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads.uploads, 1, `${mood}: uploaded once`);
    assert.equal(Object.keys(uploads.bodies[0].payload).length, 1, `${mood}: only one key copied`);
    assert.equal(Object.keys(uploads.bodies[0].payload)[0], 'board', `${mood}: the only key is board`);
    assert.equal(state.dirty, false, `${mood}: success clears dirty`);
    assert.equal(toasts.length, 0, `${mood}: success never announces`);
  });
}

// --- Copy target semantics ---------------------------------------------------------

test('persistSnapshot reads a prior own board key once and overwrites it with the new board', async () => {
  let boardReads = 0;
  const { collab, state } = makeCollab();
  const prior = { keep: 1 };
  Object.defineProperty(prior, 'board', {
    configurable: true,
    enumerable: true,
    get() { boardReads += 1; return 'old-board'; },
  });
  state.artifact.payload = prior;
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(boardReads, 1, 'the prior board key was read once by the copy');
  assert.equal(uploads.uploads, 1, 'uploaded once');
  assert.equal(uploads.bodies[0].payload.board, BOARD, 'the new board overwrites the prior one');
  assert.equal(uploads.bodies[0].payload.keep, 1, 'the other prior key was kept');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toasts.length, 0, 'success never announces');
});

test('persistSnapshot leaves the prior payload object unmutated on success', async () => {
  const { collab, state } = makeCollab();
  const prior = { keep: 1 };
  state.artifact.payload = prior;
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(uploads.uploads, 1, 'uploaded once');
  assert.equal(prior.keep, 1, 'the prior object keeps its key');
  assert.equal('board' in prior, false, 'no board key was added to the prior object');
  assert.equal(state.artifact.payload === prior, false, 'the artifact payload is a fresh copy');
  assert.equal(state.artifact.payload, uploads.bodies[0].payload, 'the fresh copy is the uploaded payload');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toasts.length, 0, 'success never announces');
});

test('persistSnapshot does not pollute Object.prototype from an own __proto__ prior key', async () => {
  const { collab, state } = makeCollab();
  state.artifact.payload = JSON.parse('{"__proto__":{"polluted":"yes"},"keep":1}');
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(uploads.uploads, 1, 'uploaded once');
  assert.equal(uploads.bodies[0].payload.keep, 1, 'the ordinary key was copied');
  assert.equal(uploads.bodies[0].payload.board, BOARD, 'the board was added');
  assert.equal(Object.prototype.hasOwnProperty.call(uploads.bodies[0].payload, '__proto__'), false,
    'the __proto__ key is not an own property of the copy');
  assert.equal({}.polluted, undefined, 'Object.prototype gained no polluted property');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toasts.length, 0, 'success never announces');
});

// --- state.artifact accessor flips ---------------------------------------------------

test('persistSnapshot announces a throwing artifact getter before serializeBoard runs', async () => {
  let serializes = 0;
  const { collab, state } = makeCollab(() => { serializes += 1; return BOARD; });
  const artifact = { id: 7, payload: { keep: 1 } };
  Object.defineProperty(state, 'artifact', {
    configurable: true,
    get() { throw new Error('artifact getter boom'); },
  });
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'a throwing artifact getter must not reject into the flush');
  assert.equal(serializes, 0, 'serializeBoard never ran');
  assert.equal(uploads.uploads, 0, 'nothing was uploaded');
  assert.equal(artifact.payload.keep, 1, 'the unreachable artifact is untouched');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: artifact getter boom');
});

test('persistSnapshot announces when the artifact getter throws on the copy read', async () => {
  let serializes = 0;
  const { collab, state } = makeCollab(() => { serializes += 1; return BOARD; });
  const artifact = { id: 7, payload: { keep: 1 } };
  let artifactReads = 0;
  Object.defineProperty(state, 'artifact', {
    configurable: true,
    get() {
      artifactReads += 1;
      if (artifactReads === 2) throw new Error('artifact second-read boom');
      return artifact;
    },
  });
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'a throwing copy-read artifact getter must not reject into the flush');
  assert.equal(serializes, 1, 'serialize ran on the first read');
  assert.equal(artifactReads, 2, 'the copy read threw');
  assert.equal(uploads.uploads, 0, 'nothing was uploaded');
  assert.equal(artifact.payload.keep, 1, 'the prior payload is untouched');
  assert.equal('board' in artifact.payload, false, 'no board leaked into the prior payload');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: artifact second-read boom');
});

test('persistSnapshot announces a TypeError when the artifact flips null on the copy payload read', async () => {
  const { collab, state } = makeCollab();
  const artifact = { id: 7, payload: { keep: 1 } };
  let artifactReads = 0;
  Object.defineProperty(state, 'artifact', {
    configurable: true,
    get() {
      artifactReads += 1;
      // Read 1: serialize argument. Read 2: the copy condition.
      // Read 3: the `.payload` access in the same copy expression.
      return artifactReads >= 3 ? null : artifact;
    },
  });
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'reading .payload off a null flip must not reject into the flush');
  assert.equal(artifactReads, 3, 'the copy expression read the artifact twice');
  assert.equal(uploads.uploads, 0, 'nothing was uploaded');
  assert.equal(artifact.payload.keep, 1, 'the prior payload is untouched');
  assert.equal(state.dirty, true, 'stays dirty');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message.startsWith('Whiteboard save failed: '), true,
    'the announcement carries the failure prefix');
  assert.equal(toasts[0].message.includes("reading 'payload'"), true,
    'the announcement names the failed payload read');
});

test('persistSnapshot uploads and clears dirty when the artifact flips null at the assignment read', async () => {
  const { collab, state } = makeCollab();
  const artifact = { id: 7, payload: { keep: 1 } };
  let artifactReads = 0;
  Object.defineProperty(state, 'artifact', {
    configurable: true,
    get() {
      artifactReads += 1;
      // Reads 1-3: serialize argument and the two copy-expression
      // reads. Read 4: the success-assignment guard.
      return artifactReads >= 4 ? null : artifact;
    },
  });
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(artifactReads, 4, 'serialize, copy, and assignment reads all ran');
  assert.equal(uploads.uploads, 1, 'uploaded once');
  assert.equal(uploads.bodies[0].payload.keep, 1, 'the prior key was copied on the second read');
  assert.equal(artifact.payload.keep, 1, 'the prior payload keeps its key');
  assert.equal('board' in artifact.payload, false, 'the assignment guard skipped the null artifact');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toasts.length, 0, 'success never announces');
});

test('persistSnapshot uploads only the board when the artifact flips null at the copy read', async () => {
  const { collab, state } = makeCollab();
  const artifact = { id: 7, payload: { keep: 1 } };
  let artifactReads = 0;
  Object.defineProperty(state, 'artifact', {
    configurable: true,
    get() {
      artifactReads += 1;
      return artifactReads === 1 ? artifact : null;
    },
  });
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(uploads.uploads, 1, 'uploaded once');
  assert.equal(Object.keys(uploads.bodies[0].payload).length, 1, 'only one key copied');
  assert.equal(Object.keys(uploads.bodies[0].payload)[0], 'board', 'the null copy fell back to an empty source');
  assert.equal(artifact.payload.keep, 1, 'the prior payload is untouched');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toasts.length, 0, 'success never announces');
});

test('persistSnapshot serializes a null artifact and uploads only the board', async () => {
  const seen = [];
  const { collab, state } = makeCollab((...args) => { seen.push(args); return BOARD; });
  state.artifact = null;
  const win = {};
  const uploads = countingUploads(win);
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(seen.length, 1, 'serializeBoard ran once');
  assert.equal(seen[0][0], null, 'serializeBoard received the null artifact');
  assert.equal(uploads.uploads, 1, 'uploaded once');
  assert.equal(Object.keys(uploads.bodies[0].payload).length, 1, 'only one key copied');
  assert.equal(uploads.bodies[0].payload.board, BOARD, 'the board was added');
  assert.equal(state.artifact, null, 'the artifact stayed null');
  assert.equal(state.dirty, false, 'success clears dirty');
  assert.equal(toasts.length, 0, 'success never announces');
});
