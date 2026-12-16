// Throwing/flipping `window` and WebSocketManager accessor reads at the
// three read sites of every collab send (sendCursor, broadcastOp,
// announcePresence, leavePresence in collab.js), plus the remaining
// window/PlexiAPI read-position flips in persistSnapshot and the
// save-failure announcement. The landed pins already cover:
//
//   - subscribe-throwing-cleanup.test.mjs: a throwing
//     window.WebSocketManager accessor / sendArtifactOp at each send
//     (window itself stable), the read-only send, and the persistSnapshot
//     api-accessor/method-accessor hazards;
//   - whiteboard-collab-snapshot-window-accessor.test.mjs: window-global
//     flips at the FIRST persistSnapshot read and at the announce reads,
//     window.PlexiAPI getter throws at the method/call reads, and
//     updateArtifact/showToast flips around persistSnapshot.
//
// Still open, and pinned here (each send reads window.WebSocketManager
// typeof, then .sendArtifactOp typeof, then .sendArtifactOp call):
//   - the `window` global accessor throwing / flipping to null / flipping
//     to a different window at EACH of those three reads, per send, with
//     exact window-read, manager-read and send counts and warn identity;
//   - WebSocketManager getter throws at each manager read, a different
//     manager (or null, or undefined at the typeof read) at the call read,
//     and sendArtifactOp getter flips to a different function, a
//     non-function, or a throw at the call read;
//   - sendArtifactOp itself throwing non-Error values (null, a string, a
//     hostile-message object): the warn keeps the thrown identity;
//   - the early returns (throttled cursor, read-only broadcast/presence,
//     missing artifact, broadcastMutation id/read-only) reading the
//     `window` global zero times, while leavePresence -- which has no
//     read-only guard -- still reads it once under the same hazard;
//   - announcePresence's currentUserId and sendCursor's pos.x throwing
//     inside the guarded send (warn, no send, cursor still stamps);
//   - persistSnapshot: window throwing / null at the METHOD and CALL
//     reads (announce recovers when the throw is exactly-once; swallowed
//     when it persists), window flipping to a different window at the
//     method or call read (the flipped window's updateArtifact is the
//     one invoked), PlexiAPI getter flips to a different API or to
//     undefined/null at the method/call reads, a capability miss that
//     reads window exactly once, the early returns and a falsy serialize
//     reading window zero times, window flipping WHILE the upload is
//     awaited (announce follows the new window; success never re-reads),
//     the announce window flipping to a hostile-toast window at the
//     call read, and a clean retry flush after a call-read window throw.
// Scalar assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';

const { createCollab } = await import('../../src/js/whiteboard/collab.js');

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
    textElements: [{ id: 't1' }],
    frames: [{ id: 'f1' }],
    connectors: [{ id: 'c1' }],
    ...extra.state,
  };
  const collab = createCollab({
    MODAL_ID: 'wb',
    SNAPSHOT_INTERVAL_MS: 1000,
    CURSOR_THROTTLE_MS: 16,
    MAX_CURSORS_AGE_MS: 60000,
    state,
    $: () => null,
    currentUserId: extra.currentUserId || (() => 'me'),
    currentUserName: () => 'Me',
    colorForPeer: () => '#fff',
    serializeBoard: extra.serializeBoard || (() => JSON.stringify({ strokes: [] })),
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

function captureWarns() {
  const warns = [];
  const original = console.warn;
  console.warn = (...args) => { warns.push(args); };
  return { warns, restore: () => { console.warn = original; } };
}

function installWindowGetter(get) {
  Object.defineProperty(globalThis, 'window', { configurable: true, get });
}

function restoreWindow(value = {}) {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    enumerable: true,
    value,
  });
}

function hostileMessage(msg) {
  const obj = {};
  Object.defineProperty(obj, 'message', {
    get() { throw new Error(msg); },
  });
  return obj;
}

const SENDS = [
  { name: 'sendCursor', op: 'cursor', invoke: (c) => c.sendCursor({ x: 1, y: 2 }) },
  { name: 'broadcastOp', op: 'stroke', invoke: (c) => c.broadcastOp('stroke', { points: [] }) },
  { name: 'announcePresence', op: 'presence', invoke: (c) => c.announcePresence() },
  { name: 'leavePresence', op: 'presence_leave', invoke: (c) => c.leavePresence() },
];

// --- Collab sends: the `window` global throws / nulls at each read ----------

for (const send of SENDS) {
  for (const throwAt of [1, 2, 3]) {
    test(`${send.name} survives the window accessor throwing at read ${throwAt} of 3`, () => {
      const { collab, state } = makeCollab();
      const boom = new Error(`window send boom @${throwAt}`);
      const sent = [];
      const win = { WebSocketManager: { sendArtifactOp: (...a) => sent.push(a) } };
      let reads = 0;
      installWindowGetter(() => {
        reads += 1;
        if (reads === throwAt) throw boom;
        return win;
      });
      const { warns, restore } = captureWarns();
      try {
        assert.doesNotThrow(() => send.invoke(collab), `${send.name}: window read ${throwAt} must not throw`);
        assert.equal(reads, throwAt, `${send.name}: reads stop at the throwing read`);
        assert.equal(sent.length, 0, `${send.name}: nothing was sent`);
        assert.equal(warns.length, 1, `${send.name}: exactly one warn`);
        assert.equal(warns[0][0], '[Whiteboard] sendArtifactOp failed:');
        assert.equal(warns[0][1], boom, `${send.name}: the warn keeps the thrown identity`);
        if (send.name === 'sendCursor') {
          assert.equal(state.lastCursorSent > 0, true, 'sendCursor still stamps the throttle before the guarded send');
        }
      } finally {
        restore();
        restoreWindow();
      }
    });
  }

  for (const nullAt of [1, 2, 3]) {
    test(`${send.name} survives window flipping to null at read ${nullAt} of 3`, () => {
      const { collab } = makeCollab();
      const sent = [];
      const win = { WebSocketManager: { sendArtifactOp: (...a) => sent.push(a) } };
      let reads = 0;
      installWindowGetter(() => {
        reads += 1;
        return reads === nullAt ? null : win;
      });
      const { warns, restore } = captureWarns();
      try {
        assert.doesNotThrow(() => send.invoke(collab), `${send.name}: a null window read must not throw`);
        assert.equal(reads, nullAt, `${send.name}: reads stop at the null read`);
        assert.equal(sent.length, 0, `${send.name}: nothing was sent`);
        assert.equal(warns.length, 1, `${send.name}: exactly one warn`);
        assert.equal(warns[0][0], '[Whiteboard] sendArtifactOp failed:');
        assert.ok(warns[0][1] instanceof TypeError, `${send.name}: reading WebSocketManager on null warns a TypeError`);
        assert.match(warns[0][1].message, /Cannot read properties of null \(reading 'WebSocketManager'\)/);
      } finally {
        restore();
        restoreWindow();
      }
    });
  }

  for (const flipAt of [2, 3]) {
    test(`${send.name} sends through the window current at the call read (flip at read ${flipAt})`, () => {
      const { collab } = makeCollab();
      const sent1 = [];
      const sent2 = [];
      const win1 = { WebSocketManager: { sendArtifactOp: (...a) => sent1.push(a) } };
      const win2 = { WebSocketManager: { sendArtifactOp: (...a) => sent2.push(a) } };
      let reads = 0;
      installWindowGetter(() => {
        reads += 1;
        return reads >= flipAt ? win2 : win1;
      });
      const { warns, restore } = captureWarns();
      try {
        assert.doesNotThrow(() => send.invoke(collab));
        assert.equal(reads, 3, `${send.name}: typeof-manager, typeof-method, and call window reads`);
        assert.equal(sent1.length, 0, `${send.name}: the first window's manager is never invoked`);
        assert.equal(sent2.length, 1, `${send.name}: the flipped-to window's manager is invoked once`);
        assert.equal(sent2[0][0], 7);
        assert.equal(sent2[0][1], send.op);
        assert.equal(warns.length, 0, `${send.name}: a clean flip never warns`);
      } finally {
        restore();
        restoreWindow();
      }
    });
  }
}

// --- Collab sends: WebSocketManager getter flips ----------------------------

for (const send of SENDS) {
  for (const throwAt of [1, 2, 3]) {
    test(`${send.name} survives the WebSocketManager getter throwing at read ${throwAt} of 3`, () => {
      const { collab } = makeCollab();
      const boom = new Error(`manager send boom @${throwAt}`);
      const sent = [];
      let managerReads = 0;
      const win = {};
      Object.defineProperty(win, 'WebSocketManager', {
        configurable: true,
        get() {
          managerReads += 1;
          if (managerReads === throwAt) throw boom;
          return { sendArtifactOp: (...a) => sent.push(a) };
        },
      });
      globalThis.window = win;
      const { warns, restore } = captureWarns();
      try {
        assert.doesNotThrow(() => send.invoke(collab), `${send.name}: manager read ${throwAt} must not throw`);
        assert.equal(managerReads, throwAt, `${send.name}: manager reads stop at the throwing read`);
        assert.equal(sent.length, 0, `${send.name}: nothing was sent`);
        assert.equal(warns.length, 1, `${send.name}: exactly one warn`);
        assert.equal(warns[0][1], boom, `${send.name}: the warn keeps the thrown identity`);
      } finally {
        restore();
        restoreWindow();
      }
    });
  }

  test(`${send.name} sends through the manager current at the call read`, () => {
    const { collab } = makeCollab();
    const sent1 = [];
    const sent2 = [];
    const mgr1 = { sendArtifactOp: (...a) => sent1.push(a) };
    const mgr2 = { sendArtifactOp: (...a) => sent2.push(a) };
    let managerReads = 0;
    const win = {};
    Object.defineProperty(win, 'WebSocketManager', {
      configurable: true,
      get() {
        managerReads += 1;
        return managerReads >= 3 ? mgr2 : mgr1;
      },
    });
    globalThis.window = win;
    const { warns, restore } = captureWarns();
    try {
      assert.doesNotThrow(() => send.invoke(collab));
      assert.equal(managerReads, 3, `${send.name}: typeof, method-typeof, and call manager reads`);
      assert.equal(sent1.length, 0, `${send.name}: the first manager is never invoked`);
      assert.equal(sent2.length, 1, `${send.name}: the call-read manager is invoked once`);
      assert.equal(sent2[0][1], send.op);
      assert.equal(warns.length, 0, `${send.name}: a clean flip never warns`);
    } finally {
      restore();
      restoreWindow();
    }
  });

  test(`${send.name} survives the manager flipping to null at the call read`, () => {
    const { collab } = makeCollab();
    const sent = [];
    const mgr = { sendArtifactOp: (...a) => sent.push(a) };
    let managerReads = 0;
    const win = {};
    Object.defineProperty(win, 'WebSocketManager', {
      configurable: true,
      get() {
        managerReads += 1;
        return managerReads >= 3 ? null : mgr;
      },
    });
    globalThis.window = win;
    const { warns, restore } = captureWarns();
    try {
      assert.doesNotThrow(() => send.invoke(collab));
      assert.equal(managerReads, 3, `${send.name}: the null call read still happens`);
      assert.equal(sent.length, 0, `${send.name}: the typeof-read function is never invoked`);
      assert.equal(warns.length, 1, `${send.name}: exactly one warn`);
      assert.ok(warns[0][1] instanceof TypeError);
      assert.match(warns[0][1].message, /Cannot read properties of null \(reading 'sendArtifactOp'\)/);
    } finally {
      restore();
      restoreWindow();
    }
  });

  test(`${send.name} capability-misses silently when the manager is undefined at the typeof read`, () => {
    const { collab } = makeCollab();
    const sent = [];
    let managerReads = 0;
    const win = {};
    Object.defineProperty(win, 'WebSocketManager', {
      configurable: true,
      get() {
        managerReads += 1;
        return managerReads === 1 ? undefined : { sendArtifactOp: (...a) => sent.push(a) };
      },
    });
    globalThis.window = win;
    const { warns, restore } = captureWarns();
    try {
      assert.doesNotThrow(() => send.invoke(collab));
      assert.equal(managerReads, 1, `${send.name}: the typeof short-circuit never re-reads the manager`);
      assert.equal(sent.length, 0, `${send.name}: the second-read manager is never invoked`);
      assert.equal(warns.length, 0, `${send.name}: a plain capability miss is not a warning`);
    } finally {
      restore();
      restoreWindow();
    }
  });
}

// --- Collab sends: sendArtifactOp getter flips + non-Error send throws -----

for (const send of SENDS) {
  test(`${send.name} warns a TypeError when sendArtifactOp turns non-function on the call read`, () => {
    const { collab } = makeCollab();
    let methodReads = 0;
    let firstCalls = 0;
    const mgr = {};
    Object.defineProperty(mgr, 'sendArtifactOp', {
      configurable: true,
      get() {
        methodReads += 1;
        if (methodReads === 1) return () => { firstCalls += 1; };
        return 'not-a-function';
      },
    });
    globalThis.window = { WebSocketManager: mgr };
    const { warns, restore } = captureWarns();
    try {
      assert.doesNotThrow(() => send.invoke(collab));
      assert.equal(methodReads, 2, `${send.name}: the typeof and call method reads`);
      assert.equal(firstCalls, 0, `${send.name}: the typeof-read function is never invoked`);
      assert.equal(warns.length, 1, `${send.name}: exactly one warn`);
      assert.equal(warns[0][0], '[Whiteboard] sendArtifactOp failed:');
      assert.ok(warns[0][1] instanceof TypeError);
      assert.match(warns[0][1].message, /sendArtifactOp is not a function/);
    } finally {
      restore();
      restoreWindow();
    }
  });

  test(`${send.name} invokes the second-read sendArtifactOp when the method flips at the call read`, () => {
    const { collab } = makeCollab();
    let methodReads = 0;
    const calls1 = [];
    const calls2 = [];
    const mgr = {};
    Object.defineProperty(mgr, 'sendArtifactOp', {
      configurable: true,
      get() {
        methodReads += 1;
        if (methodReads === 1) return (...a) => calls1.push(a);
        return (...a) => calls2.push(a);
      },
    });
    globalThis.window = { WebSocketManager: mgr };
    const { warns, restore } = captureWarns();
    try {
      assert.doesNotThrow(() => send.invoke(collab));
      assert.equal(methodReads, 2, `${send.name}: the typeof and call method reads`);
      assert.equal(calls1.length, 0, `${send.name}: the typeof-read function is never invoked`);
      assert.equal(calls2.length, 1, `${send.name}: the call-read function is invoked once`);
      assert.equal(calls2[0][1], send.op);
      assert.equal(warns.length, 0, `${send.name}: a clean flip never warns`);
    } finally {
      restore();
      restoreWindow();
    }
  });
}

for (const [mood, boom] of [
  ['null', () => null],
  ['a string', () => 'send string boom'],
  ['a hostile object', () => hostileMessage('send hostile boom')],
]) {
  for (const send of SENDS) {
    test(`${send.name} warns the thrown identity when sendArtifactOp throws ${mood}`, () => {
      const { collab } = makeCollab();
      const thrown = boom();
      const attempts = [];
      globalThis.window = {
        WebSocketManager: {
          sendArtifactOp: (...a) => { attempts.push(a); throw thrown; },
        },
      };
      const { warns, restore } = captureWarns();
      try {
        assert.doesNotThrow(() => send.invoke(collab), `${send.name}: throwing ${mood} must not escape`);
        assert.equal(attempts.length, 1, `${send.name}: the send was attempted exactly once`);
        assert.equal(attempts[0][1], send.op);
        assert.equal(warns.length, 1, `${send.name}: exactly one warn`);
        assert.equal(warns[0][0], '[Whiteboard] sendArtifactOp failed:');
        assert.equal(warns[0][1], thrown, `${send.name}: the warn keeps the thrown ${mood} identity, unread`);
      } finally {
        restore();
        restoreWindow();
      }
    });
  }
}

test('broadcastOp warns the thrown identity when sendArtifactOp getter throws at the call read', () => {
  const { collab } = makeCollab();
  const boom = new Error('method call-read boom');
  let methodReads = 0;
  let firstCalls = 0;
  const mgr = {};
  Object.defineProperty(mgr, 'sendArtifactOp', {
    configurable: true,
    get() {
      methodReads += 1;
      if (methodReads === 1) return () => { firstCalls += 1; };
      throw boom;
    },
  });
  globalThis.window = { WebSocketManager: mgr };
  const { warns, restore } = captureWarns();
  try {
    assert.doesNotThrow(() => collab.broadcastOp('stroke', { points: [] }));
    assert.equal(methodReads, 2, 'the typeof and throwing call reads');
    assert.equal(firstCalls, 0, 'the typeof-read function is never invoked');
    assert.equal(warns.length, 1, 'exactly one warn');
    assert.equal(warns[0][1], boom, 'the warn keeps the thrown identity');
  } finally {
    restore();
    restoreWindow();
  }
});

// --- Collab sends: early returns never read the `window` global ------------

const EARLY_SENDS = [
  {
    name: 'throttled sendCursor', state: () => ({ lastCursorSent: Date.now() }),
    invoke: (c) => c.sendCursor({ x: 1, y: 2 }),
  },
  {
    name: 'read-only broadcastOp', state: () => ({ readOnly: true }),
    invoke: (c) => c.broadcastOp('stroke', { points: [] }),
  },
  {
    name: 'read-only announcePresence', state: () => ({ readOnly: true }),
    invoke: (c) => c.announcePresence(),
  },
  {
    name: 'announcePresence without an artifact', state: () => ({ artifactId: null }),
    invoke: (c) => c.announcePresence(),
  },
  {
    name: 'leavePresence without an artifact', state: () => ({ artifactId: null }),
    invoke: (c) => c.leavePresence(),
  },
  {
    name: 'broadcastMutation without an id', state: () => ({}),
    invoke: (c) => c.broadcastMutation('shape', null),
  },
  {
    name: 'read-only broadcastMutation', state: () => ({ readOnly: true }),
    invoke: (c) => c.broadcastMutation('shape', 's1'),
  },
];

for (const early of EARLY_SENDS) {
  test(`${early.name} never reads a throwing window accessor`, () => {
    const { collab, state } = makeCollab({ state: early.state() });
    const stampedAt = state.lastCursorSent;
    let reads = 0;
    installWindowGetter(() => {
      reads += 1;
      throw new Error('window early boom');
    });
    const { warns, restore } = captureWarns();
    try {
      assert.doesNotThrow(() => early.invoke(collab), `${early.name}: the early return runs before any window read`);
      assert.equal(reads, 0, `${early.name}: zero window reads`);
      assert.equal(warns.length, 0, `${early.name}: no warning for a site that never sends`);
      assert.equal(state.lastCursorSent, stampedAt, `${early.name}: throttle stamp untouched`);
    } finally {
      restore();
      restoreWindow();
    }
  });
}

test('leavePresence still reads window while read-only (it has no read-only guard)', () => {
  const { collab } = makeCollab({ state: { readOnly: true } });
  const boom = new Error('window leave boom');
  let reads = 0;
  installWindowGetter(() => {
    reads += 1;
    throw boom;
  });
  const { warns, restore } = captureWarns();
  try {
    assert.doesNotThrow(() => collab.leavePresence(), 'a throwing leavePresence window read must not escape close');
    assert.equal(reads, 1, 'the typeof read is attempted despite read-only');
    assert.equal(warns.length, 1, 'exactly one warn');
    assert.equal(warns[0][1], boom);
  } finally {
    restore();
    restoreWindow();
  }
});

test('broadcastMutation shape survives the window accessor throwing at the call read', () => {
  const { collab } = makeCollab();
  const boom = new Error('mutation call boom');
  const sent = [];
  const win = { WebSocketManager: { sendArtifactOp: (...a) => sent.push(a) } };
  let reads = 0;
  installWindowGetter(() => {
    reads += 1;
    if (reads === 3) throw boom;
    return win;
  });
  const { warns, restore } = captureWarns();
  try {
    assert.doesNotThrow(() => collab.broadcastMutation('shape', 's1'));
    assert.equal(reads, 3, 'the mutation reaches broadcastOp\'s three window reads');
    assert.equal(sent.length, 0, 'nothing was sent');
    assert.equal(warns.length, 1, 'exactly one warn');
    assert.equal(warns[0][1], boom);
  } finally {
    restore();
    restoreWindow();
  }
});

// --- Collab sends: payload-argument getters inside the guarded send --------

test('announcePresence warns and does not send when currentUserId throws after the method check', () => {
  const boom = new Error('uid boom');
  const { collab } = makeCollab({ currentUserId: () => { throw boom; } });
  let managerReads = 0;
  let methodReads = 0;
  const sent = [];
  const mgr = {};
  Object.defineProperty(mgr, 'sendArtifactOp', {
    configurable: true,
    get() {
      methodReads += 1;
      return (...a) => sent.push(a);
    },
  });
  const win = {};
  Object.defineProperty(win, 'WebSocketManager', {
    configurable: true,
    get() {
      managerReads += 1;
      return mgr;
    },
  });
  globalThis.window = win;
  const { warns, restore } = captureWarns();
  try {
    assert.doesNotThrow(() => collab.announcePresence());
    assert.equal(managerReads, 2, 'the typeof-manager and typeof-method reads happened');
    assert.equal(methodReads, 1, 'the call method read never happened');
    assert.equal(sent.length, 0, 'nothing was sent');
    assert.equal(warns.length, 1, 'exactly one warn');
    assert.equal(warns[0][1], boom, 'the warn keeps the thrown identity');
  } finally {
    restore();
    restoreWindow();
  }
});

test('sendCursor warns and does not send when pos.x throws inside the call arguments', () => {
  const { collab, state } = makeCollab();
  const boom = new Error('pos boom');
  const sent = [];
  globalThis.window = { WebSocketManager: { sendArtifactOp: (...a) => sent.push(a) } };
  const pos = {};
  Object.defineProperty(pos, 'x', {
    get() { throw boom; },
  });
  const { warns, restore } = captureWarns();
  try {
    assert.doesNotThrow(() => collab.sendCursor(pos));
    assert.equal(state.lastCursorSent > 0, true, 'the throttle stamp still lands before the guarded send');
    assert.equal(sent.length, 0, 'the arguments were never evaluated into a send');
    assert.equal(warns.length, 1, 'exactly one warn');
    assert.equal(warns[0][1], boom, 'the warn keeps the thrown identity');
  } finally {
    restore();
    restoreWindow();
  }
});

// --- persistSnapshot: window-global flips at the method/call reads ----------

function persistWindowPair() {
  const counters = { uploads1: 0, uploads2: 0 };
  const toasts1 = [];
  const toasts2 = [];
  const win1 = {
    PlexiAPI: { updateArtifact: async () => { counters.uploads1 += 1; return {}; } },
    showToast: (message, kind) => toasts1.push({ message, kind }),
  };
  const win2 = {
    PlexiAPI: { updateArtifact: async () => { counters.uploads2 += 1; return {}; } },
    showToast: (message, kind) => toasts2.push({ message, kind }),
  };
  return { counters, toasts1, toasts2, win1, win2 };
}

test('persistSnapshot announces through the outer catch when window throws exactly at the method read', async () => {
  const { collab, state } = makeCollab();
  const { counters, toasts1, win1 } = persistWindowPair();
  const boom = new Error('window method-read boom');
  let reads = 0;
  installWindowGetter(() => {
    reads += 1;
    if (reads === 2) throw boom;
    return win1;
  });
  const { warns, restore } = captureWarns();
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(reads, 4, 'the typeof read, the throwing method read, and the two announce reads');
    assert.equal(counters.uploads1 + counters.uploads2, 0, 'nothing was uploaded');
    assert.equal(toasts1.length, 1, 'the recovered window announces once');
    assert.equal(toasts1[0].message, 'Whiteboard save failed: window method-read boom');
    assert.equal(toasts1[0].kind, 'error');
    assert.equal(state.dirty, true, 'stays dirty');
    assert.equal(warns.length, 0, 'persistSnapshot never warns');
  } finally {
    restore();
    restoreWindow();
  }
});

test('persistSnapshot announces through the inner catch when window throws exactly at the call read', async () => {
  const { collab, state } = makeCollab();
  const { counters, toasts1, win1 } = persistWindowPair();
  const boom = new Error('window call-read boom');
  let reads = 0;
  installWindowGetter(() => {
    reads += 1;
    if (reads === 3) throw boom;
    return win1;
  });
  const { warns, restore } = captureWarns();
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(reads, 5, 'three flush reads plus the two announce reads');
    assert.equal(counters.uploads1 + counters.uploads2, 0, 'the method was never invoked');
    assert.equal(toasts1.length, 1, 'the recovered window announces once');
    assert.equal(toasts1[0].message, 'Whiteboard save failed: window call-read boom');
    assert.equal(toasts1[0].kind, 'error');
    assert.equal(state.dirty, true, 'stays dirty');
    assert.equal(warns.length, 0, 'persistSnapshot never warns');
  } finally {
    restore();
    restoreWindow();
  }
});

test('persistSnapshot swallows the announcement when window throws from the method read onward', async () => {
  const { collab, state } = makeCollab();
  const { counters, toasts1, win1 } = persistWindowPair();
  let reads = 0;
  installWindowGetter(() => {
    reads += 1;
    if (reads >= 2) throw new Error('window late boom');
    return win1;
  });
  try {
    await assert.doesNotReject(() => collab.persistSnapshot(),
      'a persistently throwing window at the announce read must not reject');
    assert.equal(reads, 3, 'the typeof read, the throwing method read, and the throwing announce read');
    assert.equal(counters.uploads1 + counters.uploads2, 0, 'nothing was uploaded');
    assert.equal(toasts1.length, 0, 'no toast is reachable');
    assert.equal(state.dirty, true, 'stays dirty');
  } finally {
    restoreWindow();
  }
});

for (const nullAt of [2, 3]) {
  test(`persistSnapshot announces the TypeError when window flips to null at read ${nullAt}`, async () => {
    const { collab, state } = makeCollab();
    const { counters, toasts1, win1 } = persistWindowPair();
    let reads = 0;
    installWindowGetter(() => {
      reads += 1;
      return reads === nullAt ? null : win1;
    });
    try {
      await assert.doesNotReject(() => collab.persistSnapshot());
      assert.equal(reads, nullAt === 2 ? 4 : 5,
        nullAt === 2
          ? 'the typeof read, the null method read, and the two announce reads'
          : 'three flush reads plus the two announce reads');
      assert.equal(counters.uploads1 + counters.uploads2, 0, 'nothing was uploaded');
      assert.equal(toasts1.length, 1, 'announced once through the recovered window');
      assert.match(toasts1[0].message, /^Whiteboard save failed: Cannot read properties of null \(reading 'PlexiAPI'\)$/);
      assert.equal(toasts1[0].kind, 'error');
      assert.equal(state.dirty, true, 'stays dirty');
    } finally {
      restoreWindow();
    }
  });
}

for (const flipAt of [2, 3]) {
  test(`persistSnapshot uploads through the window current at the call read (flip at read ${flipAt})`, async () => {
    const { collab, state } = makeCollab();
    const { counters, toasts1, toasts2, win1, win2 } = persistWindowPair();
    let reads = 0;
    installWindowGetter(() => {
      reads += 1;
      return reads >= flipAt ? win2 : win1;
    });
    try {
      await assert.doesNotReject(() => collab.persistSnapshot());
      assert.equal(reads, 3, 'exactly the typeof, method, and call window reads');
      assert.equal(counters.uploads1, 0, 'the first window\'s API is never invoked');
      assert.equal(counters.uploads2, 1, 'the flipped-to window\'s API is invoked once');
      assert.equal(toasts1.length + toasts2.length, 0, 'success never announces');
      assert.equal(state.dirty, false, 'success clears dirty');
      assert.equal(state.artifact.payload.board, JSON.stringify({ strokes: [] }));
      assert.equal(state.artifact.payload.keep, 1, 'prior payload fields are kept');
    } finally {
      restoreWindow();
    }
  });
}

test('persistSnapshot uploads through the first window when window flips away only for the method read', async () => {
  const { collab, state } = makeCollab();
  const { counters, win1, win2 } = persistWindowPair();
  let reads = 0;
  installWindowGetter(() => {
    reads += 1;
    return reads === 2 ? win2 : win1;
  });
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(reads, 3, 'exactly the typeof, method, and call window reads');
    assert.equal(counters.uploads2, 0, 'the method-check window\'s API is never invoked');
    assert.equal(counters.uploads1, 1, 'the call-read window\'s API is invoked once');
    assert.equal(state.dirty, false, 'success clears dirty');
  } finally {
    restoreWindow();
  }
});

// --- persistSnapshot: PlexiAPI getter flips at the method/call reads --------

// apis[n] counts its own invocations; the getter returns apis[0] for reads
// 1..2 and then, per mode, apis[2] (diff at call) or a fresh selection.
function apiFlipHarness(mode) {
  const { collab, state } = makeCollab();
  const uploads = [0, 0, 0];
  const toasts = [];
  const apis = [0, 1, 2].map((i) => ({
    updateArtifact: async () => { uploads[i] += 1; return {}; },
  }));
  let apiReads = 0;
  const win = { showToast: (message, kind) => toasts.push({ message, kind }) };
  Object.defineProperty(win, 'PlexiAPI', {
    configurable: true,
    get() {
      apiReads += 1;
      if (mode === 'undef-at-2' && apiReads === 2) return undefined;
      if (mode === 'undef-at-3' && apiReads === 3) return undefined;
      if (mode === 'null-always') return null;
      if (mode === 'diff-at-3') return apis[Math.min(apiReads - 1, 2)];
      if (mode === 'diff-at-2') return apis[Math.min(apiReads - 1, 1)];
      return apis[0];
    },
  });
  return { collab, state, uploads, toasts, win, reads: () => apiReads };
}

test('persistSnapshot invokes the third-read API when PlexiAPI flips at the call read', async () => {
  const h = apiFlipHarness('diff-at-3');
  globalThis.window = h.win;
  try {
    await assert.doesNotReject(() => h.collab.persistSnapshot());
    assert.equal(h.reads(), 3, 'the typeof, method, and call PlexiAPI reads');
    assert.deepEqual(h.uploads, [0, 0, 1], 'only the call-read API is invoked');
    assert.equal(h.toasts.length, 0, 'success never announces');
    assert.equal(h.state.dirty, false, 'success clears dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot invokes the second-read API when PlexiAPI flips at the method read', async () => {
  const h = apiFlipHarness('diff-at-2');
  globalThis.window = h.win;
  try {
    await assert.doesNotReject(() => h.collab.persistSnapshot());
    assert.equal(h.reads(), 3, 'the typeof, method, and call PlexiAPI reads');
    assert.deepEqual(h.uploads, [0, 1, 0], 'only the method/call-read API is invoked');
    assert.equal(h.state.dirty, false, 'success clears dirty');
  } finally {
    restoreWindow();
  }
});

for (const [mode, at] of [['undef-at-2', 2], ['undef-at-3', 3]]) {
  test(`persistSnapshot announces a TypeError when PlexiAPI flips to undefined at read ${at}`, async () => {
    const h = apiFlipHarness(mode);
    globalThis.window = h.win;
    try {
      await assert.doesNotReject(() => h.collab.persistSnapshot());
      assert.equal(h.reads(), at, `PlexiAPI reads stop at the undefined read ${at}`);
      assert.deepEqual(h.uploads, [0, 0, 0], 'nothing was uploaded');
      assert.equal(h.toasts.length, 1, 'announced once');
      assert.match(h.toasts[0].message, /^Whiteboard save failed: Cannot read properties of undefined \(reading 'updateArtifact'\)$/);
      assert.equal(h.toasts[0].kind, 'error');
      assert.equal(h.state.dirty, true, 'stays dirty');
    } finally {
      restoreWindow();
    }
  });
}

test('persistSnapshot announces a TypeError when PlexiAPI is null at both reads', async () => {
  const h = apiFlipHarness('null-always');
  globalThis.window = h.win;
  try {
    await assert.doesNotReject(() => h.collab.persistSnapshot());
    assert.equal(h.reads(), 2, 'typeof null passes, then the method read throws');
    assert.deepEqual(h.uploads, [0, 0, 0], 'nothing was uploaded');
    assert.equal(h.toasts.length, 1, 'announced once');
    assert.match(h.toasts[0].message, /^Whiteboard save failed: Cannot read properties of null \(reading 'updateArtifact'\)$/);
    assert.equal(h.state.dirty, true, 'stays dirty');
  } finally {
    restoreWindow();
  }
});

// --- persistSnapshot: capability miss, early returns, falsy serialize -------

test('persistSnapshot capability-miss reads window exactly once even if the accessor then throws', async () => {
  const { collab, state } = makeCollab();
  let reads = 0;
  let uploads = 0;
  const win = {
    PlexiAPI: undefined,
    showToast: () => { uploads += 100; },
  };
  installWindowGetter(() => {
    reads += 1;
    if (reads > 1) throw new Error('window capability boom');
    return win;
  });
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(reads, 1, 'the typeof short-circuit never re-reads window');
    assert.equal(uploads, 0, 'a capability miss never announces');
    assert.equal(state.dirty, false, 'a plain capability miss keeps the flush a no-op');
  } finally {
    restoreWindow();
  }
});

const EARLY_PERSIST = [
  { name: 'read-only', state: { readOnly: true }, dirty: true },
  { name: 'closed', state: { closed: true }, dirty: true },
  { name: 'without an artifact', state: { artifactId: null }, dirty: true },
  { name: 'not dirty', state: { dirty: false }, dirty: false },
];

for (const early of EARLY_PERSIST) {
  test(`persistSnapshot ${early.name} flush never reads a throwing window accessor`, async () => {
    let serializes = 0;
    const { collab, state } = makeCollab({
      state: early.state,
      serializeBoard: () => { serializes += 1; return '{}'; },
    });
    let reads = 0;
    installWindowGetter(() => {
      reads += 1;
      throw new Error('window early boom');
    });
    try {
      await assert.doesNotReject(() => collab.persistSnapshot(),
        `${early.name}: the early return must not reject`);
      assert.equal(reads, 0, `${early.name}: zero window reads`);
      assert.equal(serializes, 0, `${early.name}: the board is never serialized`);
      assert.equal(state.dirty, early.dirty, `${early.name}: dirty is untouched`);
    } finally {
      restoreWindow();
    }
  });
}

test('persistSnapshot with a falsy serialize never reads window and stays dirty', async () => {
  let serializes = 0;
  const { collab, state } = makeCollab({
    serializeBoard: () => { serializes += 1; return ''; },
  });
  let reads = 0;
  installWindowGetter(() => {
    reads += 1;
    throw new Error('window falsy boom');
  });
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(serializes, 1, 'serialized once');
    assert.equal(reads, 0, 'the falsy return exits before any window read');
    assert.equal(state.dirty, true, 'the falsy flush stays dirty for a later retry');
  } finally {
    restoreWindow();
  }
});

// --- persistSnapshot: window flips while the upload is awaited --------------

test('persistSnapshot announces through the window current after the awaited error-result', async () => {
  const { collab, state } = makeCollab();
  const toasts1 = [];
  const toasts2 = [];
  let uploads = 0;
  const win2 = { showToast: (message, kind) => toasts2.push({ message, kind }) };
  const win1 = {
    PlexiAPI: {
      updateArtifact: async () => {
        uploads += 1;
        globalThis.window = win2;
        return { error: { message: 'nope' } };
      },
    },
    showToast: (message, kind) => toasts1.push({ message, kind }),
  };
  globalThis.window = win1;
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads, 1, 'the error-result upload happened once');
    assert.equal(toasts1.length, 0, 'the capability-window toast is never invoked');
    assert.equal(toasts2.length, 1, 'the post-await window toast is invoked once');
    assert.equal(toasts2[0].message, 'Whiteboard save failed: nope');
    assert.equal(toasts2[0].kind, 'error');
    assert.equal(state.dirty, true, 'stays dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot swallows the announcement when window becomes null during the awaited rejection', async () => {
  const { collab, state } = makeCollab();
  const toasts1 = [];
  let uploads = 0;
  const win1 = {
    PlexiAPI: {
      updateArtifact: async () => {
        uploads += 1;
        restoreWindow(null);
        throw new Error('offline');
      },
    },
    showToast: (message, kind) => toasts1.push({ message, kind }),
  };
  globalThis.window = win1;
  try {
    await assert.doesNotReject(() => collab.persistSnapshot(),
      'announcing through a window nulled during the await must not reject');
    assert.equal(uploads, 1, 'the rejected upload happened once');
    assert.equal(toasts1.length, 0, 'no toast is reachable through a null window');
    assert.equal(state.dirty, true, 'stays dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot succeeds when window starts throwing only during the awaited upload', async () => {
  const { collab, state } = makeCollab();
  let uploads = 0;
  const win1 = {
    PlexiAPI: {
      updateArtifact: async () => {
        uploads += 1;
        installWindowGetter(() => { throw new Error('window late boom'); });
        return {};
      },
    },
    showToast: () => { uploads += 100; },
  };
  globalThis.window = win1;
  try {
    await assert.doesNotReject(() => collab.persistSnapshot(),
      'success never re-reads window, however it flips during the await');
    assert.equal(uploads, 1, 'uploaded once, never announced');
    assert.equal(state.dirty, false, 'success clears dirty');
    assert.equal(state.artifact.payload.board, JSON.stringify({ strokes: [] }));
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot survives the announce window flipping to a hostile-toast window at the call read', async () => {
  const { collab, state } = makeCollab();
  const boom = hostileMessage('announce toast hostile');
  const toasts1 = [];
  let uploads = 0;
  const win1 = {
    PlexiAPI: {
      updateArtifact: async () => { uploads += 1; return { error: { message: 'nope' } }; },
    },
    showToast: (message, kind) => toasts1.push({ message, kind }),
  };
  const win2 = { showToast: () => { throw boom; } };
  let reads = 0;
  installWindowGetter(() => {
    reads += 1;
    return reads >= 5 ? win2 : win1;
  });
  const { warns, restore } = captureWarns();
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(reads, 5, 'three flush reads plus the two announce reads');
    assert.equal(uploads, 1, 'the error-result upload happened once');
    assert.equal(toasts1.length, 0, 'the typeof-read window toast is never invoked');
    assert.equal(state.dirty, true, 'stays dirty');
    assert.equal(warns.length, 0, 'persistSnapshot never warns');
  } finally {
    restore();
    restoreWindow();
  }
});

test('persistSnapshot retries cleanly after a window throw at the call read', async () => {
  const { collab, state } = makeCollab();
  const boom = new Error('call boom');
  const toasts = [];
  let uploads = 0;
  const win = {
    PlexiAPI: { updateArtifact: async () => { uploads += 1; return {}; } },
    showToast: (message, kind) => toasts.push({ message, kind }),
  };
  let reads = 0;
  installWindowGetter(() => {
    reads += 1;
    if (reads === 3) throw boom;
    return win;
  });
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(state.dirty, true, 'the failed flush stays dirty');
    assert.equal(toasts.length, 1, 'announced once');
    assert.equal(toasts[0].message, 'Whiteboard save failed: call boom');
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(reads, 8, 'five reads for the failed flush, three for the retry');
    assert.equal(uploads, 1, 'the retry uploads exactly once');
    assert.equal(toasts.length, 1, 'the clean retry never announces');
    assert.equal(state.dirty, false, 'the retry clears dirty');
    assert.equal(state.artifact.payload.board, JSON.stringify({ strokes: [] }));
  } finally {
    restoreWindow();
  }
});
