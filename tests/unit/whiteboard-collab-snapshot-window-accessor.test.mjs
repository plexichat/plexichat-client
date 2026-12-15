// Throwing-global-accessor flips at individual read sites around
// whiteboard snapshot saves (persistSnapshot / announceSaveFailure in
// collab.js), after the landed hostile-detail fix (the guarded outer
// catch detail) and the existing matrices:
//
//   - whiteboard-collab-announce-failures.test.mjs pins the first-order
//     path x toast-hazard matrix with Error throws, and
//   - whiteboard-collab-announce-failures-hostile.test.mjs pins hostile
//     error shapes reaching the outer catch, whole-flush null/absent
//     window, and the showToast/updateArtifact/PlexiAPI flips it lists.
//
// Still open, and pinned here (all against committed collab.js
// read sites: window.PlexiAPI typeof, .updateArtifact typeof, the
// updateArtifact call, then announceSaveFailure's typeof-window.showToast
// and window.showToast call reads):
//   - the `window` global itself via a throwing/flipping accessor on
//     globalThis: throwing from the first read, throwing at the
//     announce typeof read (plain Error / hostile object / null thrown
//     values), throwing at the announce call read, flipping to null at
//     the announce read, flipping to a different window at announce
//     (that window's toast is the one invoked), and throwing only after
//     a successful upload's three reads (success never re-reads it);
//   - window.PlexiAPI getter throws at the method read and at the call
//     read (plain, and hostile-throws-hostile at the call read), with
//     exact PlexiAPI/updateArtifact read counts;
//   - updateArtifact getter flips function<->non-function between the
//     typeof read and the call read (capability miss, then a TypeError
//     announced via the inner catch);
//   - showToast accessor / toast function throwing non-Error values
//     (null, a string, a hostile-message object) on the failure paths.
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

// An object whose `message` getter throws another hostile object.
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

function restoreWindow(value = {}) {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    enumerable: true,
    value,
  });
}

function installWindowGetter(get) {
  Object.defineProperty(globalThis, 'window', { configurable: true, get });
}

// --- The `window` global accessor itself -------------------------------------

test('persistSnapshot resolves when the window accessor throws from the first read', async () => {
  let serializes = 0;
  const { collab, state } = makeCollab(() => { serializes += 1; return '{}'; });
  let reads = 0;
  installWindowGetter(() => {
    reads += 1;
    throw new Error('window first-read boom');
  });
  const { warns, restore } = captureWarns();
  try {
    await assert.doesNotReject(() => collab.persistSnapshot(),
      'a first-read throwing window must not reject into the flush');
    assert.equal(serializes, 1, 'serialized once before the capability check');
    assert.equal(reads, 2, 'the capability read and the announce read both threw inside guards');
    assert.equal(state.dirty, true, 'stays dirty');
    assert.equal(warns.length, 0, 'persistSnapshot never warns');
  } finally {
    restore();
    restoreWindow();
  }
});

for (const [mood, boom] of [
  ['a plain Error', () => new Error('window announce boom')],
  ['null', () => null],
  ['a hostile object', () => hostileMessage('window hostile boom')],
]) {
  test(`persistSnapshot survives the window accessor throwing ${mood} at the announce read`, async () => {
    const { collab, state } = makeCollab();
    let uploads = 0;
    const win = { PlexiAPI: { updateArtifact: async () => { uploads += 1; return { error: { message: 'nope' } }; } } };
    const toasts = workingToast(win);
    let reads = 0;
    installWindowGetter(() => {
      reads += 1;
      if (reads <= 3) return win;
      throw boom();
    });
    const { warns, restore } = captureWarns();
    try {
      await assert.doesNotReject(() => collab.persistSnapshot(),
        `${mood}: a throwing announce window read must not reject into the flush`);
      assert.equal(uploads, 1, `${mood}: the error-result upload happened once`);
      assert.equal(reads, 4, `${mood}: three flush reads plus the throwing announce read`);
      assert.equal(toasts.length, 0, `${mood}: the toast was never reached`);
      assert.equal(state.dirty, true, `${mood}: stays dirty`);
      assert.equal(warns.length, 0, `${mood}: persistSnapshot never warns`);
    } finally {
      restore();
      restoreWindow();
    }
  });
}

test('persistSnapshot survives the window accessor throwing at the announce call read', async () => {
  const { collab, state } = makeCollab();
  let uploads = 0;
  const win = {
    PlexiAPI: { updateArtifact: async () => { uploads += 1; throw new Error('offline'); } },
  };
  const toasts = workingToast(win);
  let reads = 0;
  installWindowGetter(() => {
    reads += 1;
    if (reads <= 4) return win;
    throw new Error('window call-read boom');
  });
  const { warns, restore } = captureWarns();
  try {
    await assert.doesNotReject(() => collab.persistSnapshot(),
      'a throwing second window read inside announceSaveFailure must not reject');
    assert.equal(uploads, 1, 'the rejected upload happened once');
    assert.equal(reads, 5, 'three flush reads plus the typeof and call reads in announce');
    assert.equal(toasts.length, 0, 'the typeof-read toast function is never invoked');
    assert.equal(state.dirty, true, 'stays dirty');
    assert.equal(warns.length, 0, 'persistSnapshot never warns');
  } finally {
    restore();
    restoreWindow();
  }
});

test('persistSnapshot survives window flipping to null at the announce read', async () => {
  const { collab, state } = makeCollab();
  let uploads = 0;
  const win = { PlexiAPI: { updateArtifact: async () => { uploads += 1; return { error: { message: 'nope' } }; } } };
  const toasts = workingToast(win);
  let reads = 0;
  installWindowGetter(() => {
    reads += 1;
    return reads <= 3 ? win : null;
  });
  const { warns, restore } = captureWarns();
  try {
    await assert.doesNotReject(() => collab.persistSnapshot(),
      'reading showToast on a null announce window must not reject into the flush');
    assert.equal(uploads, 1, 'the error-result upload happened once');
    assert.equal(reads, 4, 'the announce typeof read is the first null read');
    assert.equal(toasts.length, 0, 'no toast is reachable through a null window');
    assert.equal(state.dirty, true, 'stays dirty');
    assert.equal(warns.length, 0, 'persistSnapshot never warns');
  } finally {
    restore();
    restoreWindow();
  }
});

test('persistSnapshot announces through the window current at announce time, not the capability window', async () => {
  const { collab, state } = makeCollab();
  const win1 = { PlexiAPI: { updateArtifact: async () => ({ error: { message: 'nope' } }) } };
  const toasts1 = workingToast(win1);
  const win2 = {};
  const toasts2 = workingToast(win2);
  let reads = 0;
  installWindowGetter(() => {
    reads += 1;
    return reads <= 3 ? win1 : win2;
  });
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(reads, 5, 'three flush reads plus the two announce reads');
    assert.equal(toasts1.length, 0, 'the capability-window toast is never invoked');
    assert.equal(toasts2.length, 1, 'the announce-window toast is invoked once');
    assert.equal(toasts2[0].message, 'Whiteboard save failed: nope');
    assert.equal(toasts2[0].kind, 'error');
    assert.equal(state.dirty, true, 'stays dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot never re-reads window after a successful upload', async () => {
  const { collab, state } = makeCollab();
  let uploads = 0;
  const api = { updateArtifact: async () => { uploads += 1; return {}; } };
  let apiReads = 0;
  const win = {};
  Object.defineProperty(win, 'PlexiAPI', {
    configurable: true,
    get() { apiReads += 1; return api; },
  });
  const toast = countingToast(win);
  let reads = 0;
  installWindowGetter(() => {
    reads += 1;
    if (reads <= 3) return win;
    throw new Error('window late boom');
  });
  try {
    await assert.doesNotReject(() => collab.persistSnapshot(),
      'a window accessor throwing only after the upload must not affect success');
    assert.equal(uploads, 1, 'uploaded once');
    assert.equal(reads, 3, 'exactly the typeof, method, and call window reads');
    assert.equal(apiReads, 3, 'PlexiAPI is read at the same three sites');
    assert.equal(toast.reads, 0, 'success never touches the toast global');
    assert.equal(state.dirty, false, 'success clears dirty');
    assert.equal(state.artifact.payload.board, JSON.stringify({ strokes: [] }),
      'the board payload is replaced');
    assert.equal(state.artifact.payload.keep, 1, 'prior payload fields are kept');
  } finally {
    restoreWindow();
  }
});

// --- window.PlexiAPI getter throws at individual reads -----------------------

test('persistSnapshot announces a PlexiAPI getter throwing on the call read', async () => {
  const { collab, state } = makeCollab();
  let uploads = 0;
  const api = { updateArtifact: async () => { uploads += 1; return {}; } };
  let apiReads = 0;
  const win = {};
  Object.defineProperty(win, 'PlexiAPI', {
    configurable: true,
    get() {
      apiReads += 1;
      if (apiReads <= 2) return api;
      throw new Error('PlexiAPI call-read boom');
    },
  });
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'a call-read PlexiAPI throw is caught by the inner transport guard');
  assert.equal(apiReads, 3, 'the typeof, method, and call reads all happened');
  assert.equal(uploads, 0, 'the method was never invoked');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: PlexiAPI call-read boom');
  assert.equal(toasts[0].kind, 'error');
  assert.equal(state.dirty, true, 'stays dirty');
});

test('persistSnapshot falls back to network error for a hostile PlexiAPI call-read throw', async () => {
  const { collab, state } = makeCollab();
  let uploads = 0;
  const api = { updateArtifact: async () => { uploads += 1; return {}; } };
  let apiReads = 0;
  const win = {};
  Object.defineProperty(win, 'PlexiAPI', {
    configurable: true,
    get() {
      apiReads += 1;
      if (apiReads <= 2) return api;
      throw hostileMessageOfHostile('PlexiAPI call-read hostile');
    },
  });
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'a hostile call-read throw must fall back at the outer catch, not reject');
  assert.equal(apiReads, 3, 'the typeof, method, and call reads all happened');
  assert.equal(uploads, 0, 'the method was never invoked');
  assert.equal(toasts.length, 1, 'announced once with the fallback');
  assert.equal(toasts[0].message, 'Whiteboard save failed: network error');
  assert.equal(toasts[0].kind, 'error');
  assert.equal(state.dirty, true, 'stays dirty');
});

test('persistSnapshot announces a PlexiAPI getter throwing on the method read', async () => {
  const { collab, state } = makeCollab();
  let methodReads = 0;
  let uploads = 0;
  const api = {};
  Object.defineProperty(api, 'updateArtifact', {
    configurable: true,
    get() {
      methodReads += 1;
      return async () => { uploads += 1; return {}; };
    },
  });
  let apiReads = 0;
  const win = {};
  Object.defineProperty(win, 'PlexiAPI', {
    configurable: true,
    get() {
      apiReads += 1;
      if (apiReads === 1) return api;
      throw new Error('PlexiAPI method-read boom');
    },
  });
  const toasts = workingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot(),
    'a method-read PlexiAPI throw reaches the outer catch announcement');
  assert.equal(apiReads, 2, 'the typeof read and the throwing method read');
  assert.equal(methodReads, 0, 'updateArtifact itself was never read');
  assert.equal(uploads, 0, 'nothing was uploaded');
  assert.equal(toasts.length, 1, 'announced once');
  assert.equal(toasts[0].message, 'Whiteboard save failed: PlexiAPI method-read boom');
  assert.equal(toasts[0].kind, 'error');
  assert.equal(state.dirty, true, 'stays dirty');
});

// --- updateArtifact getter flips function <-> non-function -------------------

test('persistSnapshot capability-misses when updateArtifact is non-function first and a function second', async () => {
  const { collab, state } = makeCollab();
  let methodReads = 0;
  let uploads = 0;
  const api = {};
  Object.defineProperty(api, 'updateArtifact', {
    configurable: true,
    get() {
      methodReads += 1;
      if (methodReads === 1) return 'not-a-function';
      return async () => { uploads += 1; return {}; };
    },
  });
  const win = { PlexiAPI: api };
  const toast = countingToast(win);
  globalThis.window = win;
  await assert.doesNotReject(() => collab.persistSnapshot());
  assert.equal(methodReads, 1, 'the capability check short-circuits before any call read');
  assert.equal(uploads, 0, 'the second-read function is never invoked');
  assert.equal(toast.reads, 0, 'a capability miss never announces');
  assert.equal(state.dirty, false, 'a plain capability miss keeps the flush a no-op');
});

test('persistSnapshot announces a TypeError when updateArtifact turns non-function on the call read', async () => {
  const { collab, state } = makeCollab();
  let methodReads = 0;
  let firstCalls = 0;
  const api = {};
  Object.defineProperty(api, 'updateArtifact', {
    configurable: true,
    get() {
      methodReads += 1;
      if (methodReads === 1) return async () => { firstCalls += 1; return {}; };
      return 'not-a-function';
    },
  });
  const win = { PlexiAPI: api };
  const toasts = workingToast(win);
  globalThis.window = win;
  const { warns, restore } = captureWarns();
  try {
    await assert.doesNotReject(() => collab.persistSnapshot(),
      'calling a non-function second read must not reject into the flush');
    assert.equal(methodReads, 2, 'the capability read and the call read');
    assert.equal(firstCalls, 0, 'the capability-check function is never invoked');
    assert.equal(toasts.length, 1, 'announced once via the inner catch');
    assert.match(toasts[0].message, /^Whiteboard save failed: .*is not a function/);
    assert.equal(toasts[0].kind, 'error');
    assert.equal(state.dirty, true, 'stays dirty');
    assert.equal(warns.length, 0, 'persistSnapshot never warns');
  } finally {
    restore();
  }
});

// --- showToast throwing non-Error values --------------------------------------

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
];

for (const [mood, boom] of [
  ['null', () => null],
  ['a string', () => 'showToast getter string boom'],
  ['a hostile object', () => hostileMessage('showToast hostile boom')],
]) {
  for (const path of FAILURE_PATHS) {
    test(`persistSnapshot ${path.name} path survives a showToast accessor throwing ${mood}`, async () => {
      const { collab, state } = makeCollab();
      const counter = { uploads: 0 };
      const win = {};
      path.setup(win, counter);
      installThrowingAccessor(win, 'showToast', boom());
      globalThis.window = win;
      const payloadBefore = state.artifact.payload;
      const { warns, restore } = captureWarns();
      try {
        await assert.doesNotReject(() => collab.persistSnapshot(),
          `${path.name}+${mood}: the announcement must not reject into the flush`);
        assert.equal(counter.uploads, path.uploads, `${path.name}+${mood}: upload attempts`);
        assert.equal(state.dirty, true, `${path.name}+${mood}: stays dirty`);
        assert.equal(state.artifact.payload, payloadBefore,
          `${path.name}+${mood}: a failed upload does not replace the board payload`);
        assert.equal(warns.length, 0, `${path.name}+${mood}: persistSnapshot never warns`);
      } finally {
        restore();
      }
    });
  }
}

test('persistSnapshot api-accessor path survives a toast function throwing a hostile object', async () => {
  const { collab, state } = makeCollab();
  const win = {};
  installThrowingAccessor(win, 'PlexiAPI', new Error('PlexiAPI accessor boom'));
  win.showToast = () => { throw hostileMessage('toast fn hostile'); };
  globalThis.window = win;
  const { warns, restore } = captureWarns();
  try {
    await assert.doesNotReject(() => collab.persistSnapshot(),
      'a hostile object thrown by the toast must not be detail-read by announceSaveFailure');
    assert.equal(state.dirty, true, 'stays dirty');
    assert.equal(warns.length, 0, 'persistSnapshot never warns');
  } finally {
    restore();
  }
});

test('persistSnapshot method-accessor path survives a toast function throwing null', async () => {
  const { collab, state } = makeCollab();
  const win = { PlexiAPI: {} };
  installThrowingAccessor(win.PlexiAPI, 'updateArtifact', new Error('updateArtifact accessor boom'));
  win.showToast = () => { throw null; };
  globalThis.window = win;
  const { warns, restore } = captureWarns();
  try {
    await assert.doesNotReject(() => collab.persistSnapshot(),
      'a null thrown by the toast must not reject into the flush');
    assert.equal(state.dirty, true, 'stays dirty');
    assert.equal(warns.length, 0, 'persistSnapshot never warns');
  } finally {
    restore();
  }
});
