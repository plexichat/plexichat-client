// Round-2 throwing/flipping accessor coverage around the collab sends
// (sendCursor, broadcastOp, announcePresence, leavePresence in
// collab.js), the persistSnapshot method/call reads, and announcements
// after window flips that land while the upload is awaited. The landed
// round-1 pins (whiteboard-collab-window-accessor-flips.test.mjs) cover
// permanent flips and throws at each read; still open, and pinned here:
//
//   - sends: the manager flipping to null/undefined for ONE read only
//     (silently still sending when it is the typeof read, a warned
//     TypeError when it is the method read), the window flipping to a
//     different window for exactly one of the three reads, a throwing
//     sendArtifactOp getter at the typeof read, a non-function
//     sendArtifactOp at the typeof read (silent miss, never re-readed),
//     a transient different function at the typeof read, and the receiver
//     identity of the call-read send;
//   - sends: payload-argument getters not yet pinned (pos.y, the
//     currentUserName/currentUserId/colorForPeer throws per send,
//     state.artifactId at the broadcastOp call, the remaining
//     broadcastMutation kinds at the window call read, and the
//     unguarded broadcastMutation lookups - shapeById, the text find,
//     currentUserId - whose throws propagate to the caller);
//   - persistSnapshot: transient PlexiAPI flips (different API or
//     null/undefined for exactly one read, including a first-read miss
//     that never re-reads), a transient non-function updateArtifact at
//     the typeof read, a window flip during serializeBoard and during
//     the payload copy, the call-read API receiver, and state.artifactId
//     / state.dirty getters throwing at the pre-try guard reads and at
//     the awaited call;
//   - await-time announcement flips: the window flipping during the
//     awaited upload to a working window, a hostile-toast window, a
//     window whose showToast turns non-function at the call read, a
//     throwing window getter, or away-and-back; the announce window
//     flipping again between its typeof and call reads; a window throw
//     exactly at the announce typeof read; state.artifact getter throws
//     at the post-await assignment reads; dirty/closed flipping during
//     the await; and a clean retry after an await-flipped announcement.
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
    currentUserName: extra.currentUserName || (() => 'Me'),
    colorForPeer: extra.colorForPeer || (() => '#fff'),
    serializeBoard: extra.serializeBoard || (() => JSON.stringify({ strokes: [] })),
    applyView() {},
    shapeById: extra.shapeById || ((id) => ({ id })),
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

const SENDS = [
  { name: 'sendCursor', op: 'cursor', invoke: (c) => c.sendCursor({ x: 1, y: 2 }) },
  { name: 'broadcastOp', op: 'stroke', invoke: (c) => c.broadcastOp('stroke', { points: [] }) },
  { name: 'announcePresence', op: 'presence', invoke: (c) => c.announcePresence() },
  { name: 'leavePresence', op: 'presence_leave', invoke: (c) => c.leavePresence() },
];

// --- Sends: manager flipping for exactly one read ----------------------------

for (const send of SENDS) {
  for (const [mood, transient] of [['null', () => null], ['undefined', () => undefined]]) {
    test(`${send.name} warns a TypeError when the manager is ${mood} only at the method read`, () => {
      const { collab } = makeCollab();
      const sent = [];
      const mgr = { sendArtifactOp: (...a) => sent.push(a) };
      let managerReads = 0;
      const win = {};
      Object.defineProperty(win, 'WebSocketManager', {
        configurable: true,
        get() {
          managerReads += 1;
          return managerReads === 2 ? transient() : mgr;
        },
      });
      globalThis.window = win;
      const { warns, restore } = captureWarns();
      try {
        assert.doesNotThrow(() => send.invoke(collab));
        assert.equal(managerReads, 2, `${send.name}: reads stop at the ${mood} method read`);
        assert.equal(sent.length, 0, `${send.name}: nothing was sent`);
        assert.equal(warns.length, 1, `${send.name}: exactly one warn`);
        assert.ok(warns[0][1] instanceof TypeError, `${send.name}: reading sendArtifactOp on ${mood} warns a TypeError`);
        assert.match(warns[0][1].message, /sendArtifactOp/);
      } finally {
        restore();
        restoreWindow();
      }
    });
  }

  test(`${send.name} still sends when the manager is null only at the typeof read`, () => {
    const { collab } = makeCollab();
    const sent = [];
    const mgr = { sendArtifactOp: (...a) => sent.push(a) };
    let managerReads = 0;
    const win = {};
    Object.defineProperty(win, 'WebSocketManager', {
      configurable: true,
      get() {
        managerReads += 1;
        return managerReads === 1 ? null : mgr;
      },
    });
    globalThis.window = win;
    const { warns, restore } = captureWarns();
    try {
      assert.doesNotThrow(() => send.invoke(collab));
      assert.equal(managerReads, 3, `${send.name}: null passes the !== undefined check, so all three reads happen`);
      assert.equal(sent.length, 1, `${send.name}: the recovered manager is invoked once`);
      assert.equal(sent[0][1], send.op);
      assert.equal(warns.length, 0, `${send.name}: a transient null typeof read never warns`);
    } finally {
      restore();
      restoreWindow();
    }
  });
}

// --- Sends: window flipping for exactly one read -----------------------------

function flipWindowHarness(onlyAt) {
  const sent1 = [];
  const sent2 = [];
  let mgrReads1 = 0;
  let mgrReads2 = 0;
  const makeWin = (onRead, sent) => {
    const win = {};
    Object.defineProperty(win, 'WebSocketManager', {
      configurable: true,
      get() {
        onRead();
        return { sendArtifactOp: (...a) => sent.push(a) };
      },
    });
    return win;
  };
  const win1 = makeWin(() => { mgrReads1 += 1; }, sent1);
  const win2 = makeWin(() => { mgrReads2 += 1; }, sent2);
  let windowReads = 0;
  installWindowGetter(() => {
    windowReads += 1;
    return windowReads === onlyAt ? win2 : win1;
  });
  return {
    sent1, sent2, windowReads: () => windowReads,
    mgrReads1: () => mgrReads1, mgrReads2: () => mgrReads2,
  };
}

for (const send of SENDS) {
  for (const onlyAt of [1, 2]) {
    test(`${send.name} sends through the first window when window flips away only at read ${onlyAt}`, () => {
      const { collab } = makeCollab();
      const h = flipWindowHarness(onlyAt);
      const { warns, restore } = captureWarns();
      try {
        assert.doesNotThrow(() => send.invoke(collab));
        assert.equal(h.windowReads(), 3, `${send.name}: all three window reads happen`);
        assert.equal(h.sent1.length, 1, `${send.name}: the call-read (first) window sends once`);
        assert.equal(h.sent1[0][1], send.op);
        assert.equal(h.sent2.length, 0, `${send.name}: the transient window never sends`);
        assert.equal(h.mgrReads1(), onlyAt === 1 ? 2 : 2, `${send.name}: the first window supplies the other two manager reads`);
        assert.equal(h.mgrReads2(), 1, `${send.name}: the transient window supplies exactly one manager read`);
        assert.equal(warns.length, 0, `${send.name}: a transient window flip never warns`);
      } finally {
        restore();
        restoreWindow();
      }
    });
  }
}

// --- Sends: sendArtifactOp getter positions ----------------------------------

for (const send of SENDS) {
  test(`${send.name} warns the thrown identity when sendArtifactOp getter throws at the typeof read`, () => {
    const { collab } = makeCollab();
    const boom = new Error(`method typeof boom ${send.name}`);
    let methodReads = 0;
    let laterCalls = 0;
    const mgr = {};
    Object.defineProperty(mgr, 'sendArtifactOp', {
      configurable: true,
      get() {
        methodReads += 1;
        if (methodReads === 1) throw boom;
        return () => { laterCalls += 1; };
      },
    });
    globalThis.window = { WebSocketManager: mgr };
    const { warns, restore } = captureWarns();
    try {
      assert.doesNotThrow(() => send.invoke(collab));
      assert.equal(methodReads, 1, `${send.name}: the throwing typeof read is the only method read`);
      assert.equal(laterCalls, 0, `${send.name}: the never-read function is never invoked`);
      assert.equal(warns.length, 1, `${send.name}: exactly one warn`);
      assert.equal(warns[0][1], boom, `${send.name}: the warn keeps the thrown identity`);
    } finally {
      restore();
      restoreWindow();
    }
  });

  for (const [mood, first] of [['a string', () => 'not-a-function'], ['null', () => null], ['undefined', () => undefined]]) {
    test(`${send.name} capability-misses silently when sendArtifactOp is ${mood} at the typeof read`, () => {
      const { collab } = makeCollab();
      let methodReads = 0;
      let laterCalls = 0;
      const mgr = {};
      Object.defineProperty(mgr, 'sendArtifactOp', {
        configurable: true,
        get() {
          methodReads += 1;
          if (methodReads === 1) return first();
          return () => { laterCalls += 1; };
        },
      });
      globalThis.window = { WebSocketManager: mgr };
      const { warns, restore } = captureWarns();
      try {
        assert.doesNotThrow(() => send.invoke(collab));
        assert.equal(methodReads, 1, `${send.name}: the typeof short-circuit never re-reads the method`);
        assert.equal(laterCalls, 0, `${send.name}: a function appearing on the next read is never invoked`);
        assert.equal(warns.length, 0, `${send.name}: a non-function typeof read is a silent capability miss`);
      } finally {
        restore();
        restoreWindow();
      }
    });
  }

  test(`${send.name} invokes the call-read sendArtifactOp after a transient different function at the typeof read`, () => {
    const { collab } = makeCollab();
    let methodReads = 0;
    const transientCalls = [];
    const steadyCalls = [];
    const mgr = {};
    Object.defineProperty(mgr, 'sendArtifactOp', {
      configurable: true,
      get() {
        methodReads += 1;
        if (methodReads === 1) return (...a) => transientCalls.push(a);
        return (...a) => steadyCalls.push(a);
      },
    });
    globalThis.window = { WebSocketManager: mgr };
    const { warns, restore } = captureWarns();
    try {
      assert.doesNotThrow(() => send.invoke(collab));
      assert.equal(methodReads, 2, `${send.name}: the typeof and call method reads`);
      assert.equal(transientCalls.length, 0, `${send.name}: the typeof-read function is never invoked`);
      assert.equal(steadyCalls.length, 1, `${send.name}: the originally-current function is invoked once`);
      assert.equal(steadyCalls[0][1], send.op);
      assert.equal(warns.length, 0, `${send.name}: a transient method flip never warns`);
    } finally {
      restore();
      restoreWindow();
    }
  });

  test(`${send.name} invokes the call-read method with the call-read manager as receiver`, () => {
    const { collab } = makeCollab();
    const receivers = [];
    const mgr1 = { sendArtifactOp: function () { receivers.push(this); } };
    const mgr2 = { sendArtifactOp: function () { receivers.push(this); } };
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
      assert.equal(receivers.length, 1, `${send.name}: exactly one invocation`);
      assert.equal(receivers[0], mgr2, `${send.name}: this is the manager current at the call read`);
      assert.equal(warns.length, 0, `${send.name}: a clean flip never warns`);
    } finally {
      restore();
      restoreWindow();
    }
  });
}

// --- Sends: payload-argument getters inside the guarded send -----------------

test('sendCursor warns and does not send when pos.y throws inside the call arguments', () => {
  let nameCalls = 0;
  const { collab, state } = makeCollab({ currentUserName: () => { nameCalls += 1; return 'Me'; } });
  const boom = new Error('pos.y boom');
  const sent = [];
  globalThis.window = { WebSocketManager: { sendArtifactOp: (...a) => sent.push(a) } };
  const pos = { x: 1 };
  Object.defineProperty(pos, 'y', { get() { throw boom; } });
  const { warns, restore } = captureWarns();
  try {
    assert.doesNotThrow(() => collab.sendCursor(pos));
    assert.equal(state.lastCursorSent > 0, true, 'the throttle stamp still lands before the guarded send');
    assert.equal(sent.length, 0, 'nothing was sent');
    assert.equal(nameCalls, 0, 'the literal stops at y, before currentUserName runs');
    assert.equal(warns.length, 1, 'exactly one warn');
    assert.equal(warns[0][1], boom, 'the warn keeps the thrown identity');
  } finally {
    restore();
    restoreWindow();
  }
});

test('sendCursor warns and does not send when currentUserName throws, before currentUserId runs', () => {
  const boom = new Error('sendCursor name boom');
  let idCalls = 0;
  const { collab, state } = makeCollab({
    currentUserName: () => { throw boom; },
    currentUserId: () => { idCalls += 1; return 'me'; },
  });
  const sent = [];
  globalThis.window = { WebSocketManager: { sendArtifactOp: (...a) => sent.push(a) } };
  const { warns, restore } = captureWarns();
  try {
    assert.doesNotThrow(() => collab.sendCursor({ x: 1, y: 2 }));
    assert.equal(state.lastCursorSent > 0, true, 'the throttle stamp still lands');
    assert.equal(sent.length, 0, 'nothing was sent');
    assert.equal(idCalls, 0, 'currentUserId never runs after the name throw');
    assert.equal(warns.length, 1, 'exactly one warn');
    assert.equal(warns[0][1], boom);
  } finally {
    restore();
    restoreWindow();
  }
});

test('sendCursor warns and does not send when currentUserId throws after the name read', () => {
  const boom = new Error('sendCursor uid boom');
  let nameCalls = 0;
  const { collab } = makeCollab({
    currentUserName: () => { nameCalls += 1; return 'Me'; },
    currentUserId: () => { throw boom; },
  });
  const sent = [];
  globalThis.window = { WebSocketManager: { sendArtifactOp: (...a) => sent.push(a) } };
  const { warns, restore } = captureWarns();
  try {
    assert.doesNotThrow(() => collab.sendCursor({ x: 1, y: 2 }));
    assert.equal(nameCalls, 1, 'the name was read before the id throw');
    assert.equal(sent.length, 0, 'nothing was sent');
    assert.equal(warns.length, 1, 'exactly one warn');
    assert.equal(warns[0][1], boom);
  } finally {
    restore();
    restoreWindow();
  }
});

test('announcePresence warns and does not send when currentUserName throws, before colorForPeer runs', () => {
  const boom = new Error('presence name boom');
  let colorCalls = 0;
  let managerReads = 0;
  let methodReads = 0;
  const { collab } = makeCollab({
    currentUserName: () => { throw boom; },
    colorForPeer: () => { colorCalls += 1; return '#fff'; },
  });
  const sent = [];
  const mgr = {};
  Object.defineProperty(mgr, 'sendArtifactOp', {
    configurable: true,
    get() { methodReads += 1; return (...a) => sent.push(a); },
  });
  const win = {};
  Object.defineProperty(win, 'WebSocketManager', {
    configurable: true,
    get() { managerReads += 1; return mgr; },
  });
  globalThis.window = win;
  const { warns, restore } = captureWarns();
  try {
    assert.doesNotThrow(() => collab.announcePresence());
    assert.equal(managerReads, 3, 'the callee manager read happens before the literal arguments run');
    assert.equal(methodReads, 2, 'the callee method read happens before the literal arguments run');
    assert.equal(colorCalls, 0, 'colorForPeer never runs after the name throw');
    assert.equal(sent.length, 0, 'nothing was sent');
    assert.equal(warns.length, 1, 'exactly one warn');
    assert.equal(warns[0][1], boom);
  } finally {
    restore();
    restoreWindow();
  }
});

test('announcePresence warns and does not send when colorForPeer throws after the name read', () => {
  const boom = new Error('presence color boom');
  let nameCalls = 0;
  let colorArgs = null;
  const { collab } = makeCollab({
    currentUserName: () => { nameCalls += 1; return 'Me'; },
    colorForPeer: (id) => { colorArgs = id; throw boom; },
  });
  const sent = [];
  globalThis.window = { WebSocketManager: { sendArtifactOp: (...a) => sent.push(a) } };
  const { warns, restore } = captureWarns();
  try {
    assert.doesNotThrow(() => collab.announcePresence());
    assert.equal(nameCalls, 1, 'the name was read before the color throw');
    assert.equal(colorArgs, 'me', 'colorForPeer received the current user id');
    assert.equal(sent.length, 0, 'nothing was sent');
    assert.equal(warns.length, 1, 'exactly one warn');
    assert.equal(warns[0][1], boom);
  } finally {
    restore();
    restoreWindow();
  }
});

test('leavePresence warns and does not send when currentUserId throws inside the call arguments', () => {
  const boom = new Error('leave uid boom');
  let managerReads = 0;
  let methodReads = 0;
  const { collab } = makeCollab({ currentUserId: () => { throw boom; } });
  const sent = [];
  const mgr = {};
  Object.defineProperty(mgr, 'sendArtifactOp', {
    configurable: true,
    get() { methodReads += 1; return (...a) => sent.push(a); },
  });
  const win = {};
  Object.defineProperty(win, 'WebSocketManager', {
    configurable: true,
    get() { managerReads += 1; return mgr; },
  });
  globalThis.window = win;
  const { warns, restore } = captureWarns();
  try {
    assert.doesNotThrow(() => collab.leavePresence());
    assert.equal(managerReads, 3, 'the callee manager read happens before the literal arguments run');
    assert.equal(methodReads, 2, 'the callee method read happens before the arguments throw');
    assert.equal(sent.length, 0, 'nothing was sent');
    assert.equal(warns.length, 1, 'exactly one warn');
    assert.equal(warns[0][1], boom);
  } finally {
    restore();
    restoreWindow();
  }
});

test('broadcastOp warns the thrown identity when state.artifactId getter throws at the call read', () => {
  const { collab, state } = makeCollab();
  const boom = new Error('artifactId call boom');
  let idReads = 0;
  Object.defineProperty(state, 'artifactId', {
    configurable: true,
    get() {
      idReads += 1;
      throw boom;
    },
  });
  let managerReads = 0;
  let methodReads = 0;
  const sent = [];
  const mgr = {};
  Object.defineProperty(mgr, 'sendArtifactOp', {
    configurable: true,
    get() { methodReads += 1; return (...a) => sent.push(a); },
  });
  const win = {};
  Object.defineProperty(win, 'WebSocketManager', {
    configurable: true,
    get() { managerReads += 1; return mgr; },
  });
  globalThis.window = win;
  const { warns, restore } = captureWarns();
  try {
    assert.doesNotThrow(() => collab.broadcastOp('stroke', { points: [] }));
    assert.equal(idReads, 1, 'broadcastOp reads artifactId only for the call');
    assert.equal(managerReads, 3, 'the typeof, method, and callee manager reads happened');
    assert.equal(methodReads, 2, 'the typeof and callee method reads happened');
    assert.equal(sent.length, 0, 'nothing was sent');
    assert.equal(warns.length, 1, 'exactly one warn');
    assert.equal(warns[0][1], boom, 'the warn keeps the thrown identity');
  } finally {
    restore();
    restoreWindow();
  }
});

for (const [kind, id] of [['text', 't1'], ['frame', 'f1'], ['connector', 'c1']]) {
  test(`broadcastMutation ${kind} survives the window accessor throwing at the call read`, () => {
    const { collab } = makeCollab();
    const boom = new Error(`mutation ${kind} call boom`);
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
      assert.doesNotThrow(() => collab.broadcastMutation(kind, id));
      assert.equal(reads, 3, 'the mutation reaches broadcastOp\'s three window reads');
      assert.equal(sent.length, 0, 'nothing was sent');
      assert.equal(warns.length, 1, 'exactly one warn');
      assert.equal(warns[0][1], boom);
    } finally {
      restore();
      restoreWindow();
    }
  });
}

test('broadcastMutation propagates a shapeById throw before any window read', () => {
  const boom = new Error('shapeById boom');
  const { collab } = makeCollab({ shapeById: () => { throw boom; } });
  let reads = 0;
  installWindowGetter(() => { reads += 1; return {}; });
  const { warns, restore } = captureWarns();
  try {
    assert.throws(() => collab.broadcastMutation('shape', 's1'), (err) => err === boom);
    assert.equal(reads, 0, 'the lookup runs before broadcastOp and outside its try');
    assert.equal(warns.length, 0, 'no warn for a throw outside broadcastOp');
  } finally {
    restore();
    restoreWindow();
  }
});

test('broadcastMutation propagates a text find id-getter throw before any window read', () => {
  const boom = new Error('text id boom');
  const elem = {};
  Object.defineProperty(elem, 'id', { get() { throw boom; } });
  const { collab } = makeCollab({ state: { textElements: [elem] } });
  let reads = 0;
  installWindowGetter(() => { reads += 1; return {}; });
  const { warns, restore } = captureWarns();
  try {
    assert.throws(() => collab.broadcastMutation('text', 't1'), (err) => err === boom);
    assert.equal(reads, 0, 'the find runs before broadcastOp and outside its try');
    assert.equal(warns.length, 0, 'no warn for a throw outside broadcastOp');
  } finally {
    restore();
    restoreWindow();
  }
});

test('broadcastMutation propagates a currentUserId throw before broadcastOp runs', () => {
  const boom = new Error('mutation uid boom');
  let shapeCalls = 0;
  const { collab } = makeCollab({
    currentUserId: () => { throw boom; },
    shapeById: (id) => { shapeCalls += 1; return { id }; },
  });
  let reads = 0;
  installWindowGetter(() => { reads += 1; return {}; });
  const { warns, restore } = captureWarns();
  try {
    assert.throws(() => collab.broadcastMutation('shape', 's1'), (err) => err === boom);
    assert.equal(shapeCalls, 1, 'the shape was resolved before the argument throw');
    assert.equal(reads, 0, 'currentUserId is evaluated before broadcastOp is entered');
    assert.equal(warns.length, 0, 'no warn: the throw escapes broadcastMutation uncaught');
  } finally {
    restore();
    restoreWindow();
  }
});

// --- persistSnapshot: transient method/call read flips -----------------------

function persistPair() {
  const toasts1 = [];
  const toasts2 = [];
  let uploads1 = 0;
  let uploads2 = 0;
  const win1 = {
    PlexiAPI: { updateArtifact: async () => { uploads1 += 1; return {}; } },
    showToast: (message, kind) => toasts1.push({ message, kind }),
  };
  const win2 = {
    PlexiAPI: { updateArtifact: async () => { uploads2 += 1; return {}; } },
    showToast: (message, kind) => toasts2.push({ message, kind }),
  };
  return {
    toasts1, toasts2, win1, win2,
    uploads1: () => uploads1, uploads2: () => uploads2,
  };
}

test('persistSnapshot invokes the first-read API when PlexiAPI flips away only at the method read', async () => {
  const { collab, state } = makeCollab();
  const uploads = [0, 0];
  const toasts = [];
  const apis = [0, 1].map((i) => ({
    updateArtifact: async () => { uploads[i] += 1; return {}; },
  }));
  let apiReads = 0;
  const win = { showToast: (message, kind) => toasts.push({ message, kind }) };
  Object.defineProperty(win, 'PlexiAPI', {
    configurable: true,
    get() {
      apiReads += 1;
      return apiReads === 2 ? apis[1] : apis[0];
    },
  });
  globalThis.window = win;
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(apiReads, 3, 'the typeof, method, and call PlexiAPI reads');
    assert.equal(uploads[0], 1, 'the call-read (first) API is invoked once');
    assert.equal(uploads[1], 0, 'the transient method-read API is never invoked');
    assert.equal(toasts.length, 0, 'success never announces');
    assert.equal(state.dirty, false, 'success clears dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot announces through the outer catch when the PlexiAPI getter throws at the typeof read', async () => {
  const { collab, state } = makeCollab();
  const boom = new Error('api typeof boom');
  const toasts = [];
  let apiReads = 0;
  let uploads = 0;
  const win = { showToast: (message, kind) => toasts.push({ message, kind }) };
  Object.defineProperty(win, 'PlexiAPI', {
    configurable: true,
    get() {
      apiReads += 1;
      if (apiReads === 1) throw boom;
      return { updateArtifact: async () => { uploads += 1; return {}; } };
    },
  });
  globalThis.window = win;
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(apiReads, 1, 'reads stop at the throwing typeof read');
    assert.equal(uploads, 0, 'nothing was uploaded');
    assert.equal(toasts.length, 1, 'announced once through the outer catch');
    assert.equal(toasts[0].message, 'Whiteboard save failed: api typeof boom');
    assert.equal(toasts[0].kind, 'error');
    assert.equal(state.dirty, true, 'stays dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot uploads when PlexiAPI is null only at the typeof read', async () => {
  const { collab, state } = makeCollab();
  const toasts = [];
  let apiReads = 0;
  let uploads = 0;
  const win = { showToast: (message, kind) => toasts.push({ message, kind }) };
  Object.defineProperty(win, 'PlexiAPI', {
    configurable: true,
    get() {
      apiReads += 1;
      if (apiReads === 1) return null;
      return { updateArtifact: async () => { uploads += 1; return {}; } };
    },
  });
  globalThis.window = win;
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(apiReads, 3, 'null passes the !== undefined check, so all three reads happen');
    assert.equal(uploads, 1, 'the recovered API uploads once');
    assert.equal(toasts.length, 0, 'success never announces');
    assert.equal(state.dirty, false, 'success clears dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot capability-misses on a first-read undefined PlexiAPI and never re-reads', async () => {
  const { collab, state } = makeCollab();
  const toasts = [];
  let apiReads = 0;
  let uploads = 0;
  const win = { showToast: (message, kind) => toasts.push({ message, kind }) };
  Object.defineProperty(win, 'PlexiAPI', {
    configurable: true,
    get() {
      apiReads += 1;
      if (apiReads === 1) return undefined;
      return { updateArtifact: async () => { uploads += 1; return {}; } };
    },
  });
  globalThis.window = win;
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(apiReads, 1, 'the typeof short-circuit never re-reads PlexiAPI');
    assert.equal(uploads, 0, 'an API appearing on the next read is never invoked');
    assert.equal(toasts.length, 0, 'a capability miss never announces');
    assert.equal(state.dirty, false, 'a plain capability miss keeps the flush a no-op');
    assert.equal(state.artifact.payload.board, undefined, 'the payload is never assigned on a capability miss');
  } finally {
    restoreWindow();
  }
});

for (const [mood, first] of [['a string', () => 'x'], ['null', () => null], ['undefined', () => undefined]]) {
  test(`persistSnapshot capability-misses when updateArtifact is ${mood} only at the typeof read`, async () => {
    const { collab, state } = makeCollab();
    const toasts = [];
    let methodReads = 0;
    let uploads = 0;
    const api = {};
    Object.defineProperty(api, 'updateArtifact', {
      configurable: true,
      get() {
        methodReads += 1;
        if (methodReads === 1) return first();
        return async () => { uploads += 1; return {}; };
      },
    });
    const win = {
      PlexiAPI: api,
      showToast: (message, kind) => toasts.push({ message, kind }),
    };
    globalThis.window = win;
    try {
      await assert.doesNotReject(() => collab.persistSnapshot());
      assert.equal(methodReads, 1, 'the typeof short-circuit never re-reads the method');
      assert.equal(uploads, 0, 'a working method on the next read is never invoked');
      assert.equal(toasts.length, 0, 'a capability miss never announces');
      assert.equal(state.dirty, false, 'a plain capability miss keeps the flush a no-op');
      assert.equal(state.artifact.payload.board, undefined, 'the payload is never assigned on a capability miss');
    } finally {
      restoreWindow();
    }
  });
}

test('persistSnapshot uploads through the first window when window flips away only at the typeof read', async () => {
  const { collab, state } = makeCollab();
  const p = persistPair();
  let windowReads = 0;
  installWindowGetter(() => {
    windowReads += 1;
    return windowReads === 1 ? p.win2 : p.win1;
  });
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(windowReads, 3, 'exactly the typeof, method, and call window reads');
    assert.equal(p.uploads1(), 1, 'the call-read (first) window uploads once');
    assert.equal(p.uploads2(), 0, 'the transient typeof window never uploads');
    assert.equal(state.dirty, false, 'success clears dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot uploads through the window serializeBoard flipped to', async () => {
  const p = persistPair();
  globalThis.window = p.win1;
  const { collab, state } = makeCollab({
    serializeBoard: () => {
      globalThis.window = p.win2;
      return JSON.stringify({ strokes: [] });
    },
  });
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(p.uploads1(), 0, 'the pre-serialize window never uploads');
    assert.equal(p.uploads2(), 1, 'the window current at the capability reads uploads once');
    assert.equal(state.dirty, false, 'success clears dirty');
    assert.equal(state.artifact.payload.keep, 1, 'prior payload fields are kept');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot swallows the announcement when serializeBoard flips window to null', async () => {
  const p = persistPair();
  globalThis.window = p.win1;
  const { collab, state } = makeCollab({
    serializeBoard: () => {
      restoreWindow(null);
      return JSON.stringify({ strokes: [] });
    },
  });
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(p.uploads1() + p.uploads2(), 0, 'nothing was uploaded');
    assert.equal(p.toasts1.length + p.toasts2.length, 0, 'no toast is reachable through a null window');
    assert.equal(state.dirty, true, 'stays dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot uploads through the window the payload copy flipped to', async () => {
  const p = persistPair();
  globalThis.window = p.win1;
  const prior = {};
  Object.defineProperty(prior, 'keep', {
    enumerable: true,
    get() {
      globalThis.window = p.win2;
      return 1;
    },
  });
  const { collab, state } = makeCollab({ state: { artifact: { id: 7, payload: prior } } });
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(p.uploads1(), 0, 'the pre-copy window never uploads');
    assert.equal(p.uploads2(), 1, 'the window current after the copy uploads once');
    assert.equal(state.dirty, false, 'success clears dirty');
    assert.equal(state.artifact.payload.keep, 1, 'the flipped copy reads the prior field');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot invokes the call-read updateArtifact with the call-read API as receiver', async () => {
  const { collab, state } = makeCollab();
  const receivers = [];
  const api1 = { updateArtifact: async function () { receivers.push(this); return {}; } };
  const api2 = { updateArtifact: async function () { receivers.push(this); return {}; } };
  let apiReads = 0;
  const win = { showToast: () => { receivers.push('toast'); } };
  Object.defineProperty(win, 'PlexiAPI', {
    configurable: true,
    get() {
      apiReads += 1;
      return apiReads >= 3 ? api2 : api1;
    },
  });
  globalThis.window = win;
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(apiReads, 3, 'the typeof, method, and call PlexiAPI reads');
    assert.equal(receivers.length, 1, 'exactly one invocation');
    assert.equal(receivers[0], api2, 'this is the API current at the call read');
    assert.equal(state.dirty, false, 'success clears dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot announces through the inner catch when state.artifactId getter throws at the call read', async () => {
  const { collab, state } = makeCollab();
  const boom = new Error('artifactId guard-call boom');
  let idReads = 0;
  Object.defineProperty(state, 'artifactId', {
    configurable: true,
    get() {
      idReads += 1;
      if (idReads === 2) throw boom;
      return 7;
    },
  });
  const toasts = [];
  let uploads = 0;
  let apiReads = 0;
  const win = { showToast: (message, kind) => toasts.push({ message, kind }) };
  Object.defineProperty(win, 'PlexiAPI', {
    configurable: true,
    get() {
      apiReads += 1;
      return { updateArtifact: async () => { uploads += 1; return {}; } };
    },
  });
  globalThis.window = win;
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(idReads, 2, 'the guard read and the throwing call read');
    assert.equal(apiReads, 3, 'the call receiver was read before the argument throw');
    assert.equal(uploads, 0, 'the method was never invoked');
    assert.equal(toasts.length, 1, 'announced once through the inner catch');
    assert.equal(toasts[0].message, 'Whiteboard save failed: artifactId guard-call boom');
    assert.equal(state.dirty, true, 'stays dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot rejects when state.artifactId getter throws at the guard read', async () => {
  const boom = new Error('artifactId guard boom');
  let serializes = 0;
  const { collab, state } = makeCollab({
    serializeBoard: () => { serializes += 1; return '{}'; },
  });
  Object.defineProperty(state, 'artifactId', {
    configurable: true,
    get() { throw boom; },
  });
  let windowReads = 0;
  installWindowGetter(() => { windowReads += 1; return {}; });
  try {
    await assert.rejects(() => collab.persistSnapshot(), (err) => err === boom);
    assert.equal(serializes, 0, 'the board is never serialized');
    assert.equal(windowReads, 0, 'zero window reads');
    assert.equal(state.dirty, true, 'dirty is untouched');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot rejects when state.dirty getter throws at the guard read', async () => {
  const boom = new Error('dirty guard boom');
  let serializes = 0;
  const { collab, state } = makeCollab({
    serializeBoard: () => { serializes += 1; return '{}'; },
  });
  let dirtyReads = 0;
  Object.defineProperty(state, 'dirty', {
    configurable: true,
    get() {
      dirtyReads += 1;
      throw boom;
    },
  });
  let windowReads = 0;
  installWindowGetter(() => { windowReads += 1; return {}; });
  try {
    await assert.rejects(() => collab.persistSnapshot(), (err) => err === boom);
    assert.equal(dirtyReads, 1, 'the throwing guard read is the only dirty read');
    assert.equal(serializes, 0, 'the board is never serialized');
    assert.equal(windowReads, 0, 'zero window reads');
  } finally {
    restoreWindow();
  }
});

// --- persistSnapshot: window flips while the upload is awaited ---------------

test('persistSnapshot announces a rejection through the window flipped during the await', async () => {
  const { collab, state } = makeCollab();
  const toasts1 = [];
  const toasts2 = [];
  let uploads = 0;
  const win2 = { showToast: (message, kind) => toasts2.push({ message, kind }) };
  let windowReads = 0;
  let flipped = false;
  const win1Flip = {
    PlexiAPI: {
      updateArtifact: async () => {
        uploads += 1;
        flipped = true;
        throw new Error('offline during flip');
      },
    },
    showToast: (message, kind) => toasts1.push({ message, kind }),
  };
  installWindowGetter(() => {
    windowReads += 1;
    return flipped ? win2 : win1Flip;
  });
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads, 1, 'the rejected upload happened once');
    assert.equal(windowReads, 5, 'three flush reads plus the two announce reads');
    assert.equal(toasts1.length, 0, 'the capability-window toast is never invoked');
    assert.equal(toasts2.length, 1, 'the post-await window toast is invoked once');
    assert.equal(toasts2[0].message, 'Whiteboard save failed: offline during flip');
    assert.equal(toasts2[0].kind, 'error');
    assert.equal(state.dirty, true, 'stays dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot swallows a rejection announcement when the await flips window to a hostile-toast window', async () => {
  const { collab, state } = makeCollab();
  const toasts1 = [];
  let uploads = 0;
  const win2 = { showToast: () => { throw new Error('hostile toast during await'); } };
  const win1 = {
    PlexiAPI: {
      updateArtifact: async () => {
        uploads += 1;
        globalThis.window = win2;
        throw new Error('offline');
      },
    },
    showToast: (message, kind) => toasts1.push({ message, kind }),
  };
  globalThis.window = win1;
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads, 1, 'the rejected upload happened once');
    assert.equal(toasts1.length, 0, 'the capability-window toast is never invoked');
    assert.equal(state.dirty, true, 'stays dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot announces through the third window when the announce flips again after an await flip', async () => {
  const { collab, state } = makeCollab();
  const toasts1 = [];
  const toasts2 = [];
  const toasts3 = [];
  let uploads = 0;
  const win2 = { showToast: (message, kind) => toasts2.push({ message, kind }) };
  const win3 = { showToast: (message, kind) => toasts3.push({ message, kind }) };
  const win1 = {
    PlexiAPI: {
      updateArtifact: async () => { uploads += 1; return { error: { message: 'nope' } }; },
    },
    showToast: (message, kind) => toasts1.push({ message, kind }),
  };
  let windowReads = 0;
  installWindowGetter(() => {
    windowReads += 1;
    if (windowReads >= 5) return win3;
    if (windowReads === 4) return win2;
    return win1;
  });
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads, 1, 'the error-result upload happened once');
    assert.equal(windowReads, 5, 'three flush reads plus the two announce reads');
    assert.equal(toasts1.length, 0, 'the capability-window toast is never invoked');
    assert.equal(toasts2.length, 0, 'the typeof-read post-await toast is never invoked');
    assert.equal(toasts3.length, 1, 'the call-read window toast is invoked once');
    assert.equal(toasts3[0].message, 'Whiteboard save failed: nope');
    assert.equal(state.dirty, true, 'stays dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot swallows the announcement when the announce call read flips window to null after an await flip', async () => {
  const { collab, state } = makeCollab();
  const toasts1 = [];
  const toasts2 = [];
  let uploads = 0;
  const win2 = { showToast: (message, kind) => toasts2.push({ message, kind }) };
  const win1 = {
    PlexiAPI: {
      updateArtifact: async () => { uploads += 1; return { error: { message: 'nope' } }; },
    },
    showToast: (message, kind) => toasts1.push({ message, kind }),
  };
  let windowReads = 0;
  installWindowGetter(() => {
    windowReads += 1;
    return windowReads >= 5 ? null : win1;
  });
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads, 1, 'the error-result upload happened once');
    assert.equal(windowReads, 5, 'three flush reads plus the typeof and null call announce reads');
    assert.equal(toasts1.length, 0, 'no toast is reachable');
    assert.equal(toasts2.length, 0, 'the post-await window toast is read for typeof but never invoked');
    assert.equal(state.dirty, true, 'stays dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot swallows a rejection announcement when the await-flipped showToast turns non-function at the call read', async () => {
  const { collab, state } = makeCollab();
  const toasts1 = [];
  let uploads = 0;
  let toastReads = 0;
  const win2 = {};
  Object.defineProperty(win2, 'showToast', {
    configurable: true,
    get() {
      toastReads += 1;
      return toastReads === 1 ? () => {} : 'not-a-function';
    },
  });
  const win1 = {
    PlexiAPI: {
      updateArtifact: async () => {
        uploads += 1;
        globalThis.window = win2;
        throw new Error('offline');
      },
    },
    showToast: (message, kind) => toasts1.push({ message, kind }),
  };
  globalThis.window = win1;
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads, 1, 'the rejected upload happened once');
    assert.equal(toastReads, 2, 'the typeof and non-function call showToast reads');
    assert.equal(toasts1.length, 0, 'the capability-window toast is never invoked');
    assert.equal(state.dirty, true, 'stays dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot swallows an error-result announcement when window starts throwing during the await', async () => {
  const { collab, state } = makeCollab();
  const toasts1 = [];
  let uploads = 0;
  let lateReads = 0;
  const win1 = {
    PlexiAPI: {
      updateArtifact: async () => {
        uploads += 1;
        installWindowGetter(() => {
          lateReads += 1;
          throw new Error('window late announce boom');
        });
        return { error: { message: 'nope' } };
      },
    },
    showToast: (message, kind) => toasts1.push({ message, kind }),
  };
  globalThis.window = win1;
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads, 1, 'the error-result upload happened once');
    assert.equal(lateReads, 1, 'the announce typeof read is attempted once and swallowed');
    assert.equal(toasts1.length, 0, 'no toast is reachable');
    assert.equal(state.dirty, true, 'stays dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot swallows the announcement when window throws exactly at the announce typeof read', async () => {
  const { collab, state } = makeCollab();
  const p = persistPair();
  const win1 = {
    PlexiAPI: { updateArtifact: async () => ({ error: { message: 'nope' } }) },
    showToast: p.win1.showToast,
  };
  let windowReads = 0;
  installWindowGetter(() => {
    windowReads += 1;
    if (windowReads === 4) throw new Error('announce typeof boom');
    return win1;
  });
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(windowReads, 4, 'reads stop at the throwing announce typeof read');
    assert.equal(p.toasts1.length, 0, 'the announcement is never retried');
    assert.equal(state.dirty, true, 'stays dirty');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot announces through the first window when window flips away and back during the await', async () => {
  const { collab, state } = makeCollab();
  const p = persistPair();
  const win1 = {
    PlexiAPI: {
      updateArtifact: async () => {
        globalThis.window = p.win2;
        globalThis.window = win1;
        return { error: { message: 'nope' } };
      },
    },
    showToast: p.win1.showToast,
  };
  globalThis.window = win1;
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(p.uploads1(), 0, 'the first window API is replaced by the inline one for this flush');
    assert.equal(p.toasts1.length, 1, 'the restored first window announces once');
    assert.equal(p.toasts1[0].message, 'Whiteboard save failed: nope');
    assert.equal(p.toasts2.length, 0, 'the transient window never announces');
    assert.equal(state.dirty, true, 'stays dirty');
  } finally {
    restoreWindow();
  }
});

for (const throwAt of [4, 5]) {
  test(`persistSnapshot announces and stays dirty when the artifact getter throws at the assignment read ${throwAt}`, async () => {
    const { collab, state } = makeCollab();
    const artifactObj = { id: 7, payload: { keep: 1 } };
    const boom = new Error(`artifact assignment boom @${throwAt}`);
    let artifactReads = 0;
    Object.defineProperty(state, 'artifact', {
      configurable: true,
      get() {
        artifactReads += 1;
        if (artifactReads === throwAt) throw boom;
        return artifactObj;
      },
    });
    const toasts = [];
    let uploads = 0;
    globalThis.window = {
      PlexiAPI: { updateArtifact: async () => { uploads += 1; return {}; } },
      showToast: (message, kind) => toasts.push({ message, kind }),
    };
    try {
      await assert.doesNotReject(() => collab.persistSnapshot());
      assert.equal(uploads, 1, 'the upload itself succeeded once');
      assert.equal(artifactReads, throwAt, 'reads stop at the throwing assignment read');
      assert.equal(toasts.length, 1, 'announced once through the outer catch');
      assert.equal(toasts[0].message, `Whiteboard save failed: artifact assignment boom @${throwAt}`);
      assert.equal(state.dirty, true, 'the failed assignment keeps the board dirty');
      assert.equal(artifactObj.payload.keep, 1, 'the prior payload is untouched');
      assert.equal(artifactObj.payload.board, undefined, 'no board was assigned');
    } finally {
      restoreWindow();
    }
  });
}

test('persistSnapshot leaves an externally cleared dirty flag cleared after an awaited error-result', async () => {
  const { collab, state } = makeCollab();
  const toasts = [];
  globalThis.window = {
    PlexiAPI: {
      updateArtifact: async () => {
        state.dirty = false;
        return { error: { message: 'nope' } };
      },
    },
    showToast: (message, kind) => toasts.push({ message, kind }),
  };
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(toasts.length, 1, 'the failure still announces');
    assert.equal(toasts[0].message, 'Whiteboard save failed: nope');
    assert.equal(state.dirty, false, 'the error path returns without restoring the externally cleared flag');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot still assigns the payload and clears dirty when closed flips during the await', async () => {
  const { collab, state } = makeCollab();
  let uploads = 0;
  globalThis.window = {
    PlexiAPI: {
      updateArtifact: async () => {
        uploads += 1;
        state.closed = true;
        return {};
      },
    },
    showToast: () => { uploads += 100; },
  };
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads, 1, 'uploaded once, never announced');
    assert.equal(state.artifact.payload.board, JSON.stringify({ strokes: [] }), 'the payload is still assigned after the await');
    assert.equal(state.dirty, false, 'dirty is still cleared despite the mid-await close');
  } finally {
    restoreWindow();
  }
});

test('persistSnapshot retries cleanly after an await-flipped rejection announcement', async () => {
  const { collab, state } = makeCollab();
  const toasts1 = [];
  const toasts2 = [];
  let uploads = 0;
  let failFirst = true;
  const win2 = { showToast: (message, kind) => toasts2.push({ message, kind }) };
  const win1 = {
    PlexiAPI: {
      updateArtifact: async () => {
        uploads += 1;
        if (failFirst) {
          failFirst = false;
          globalThis.window = win2;
          throw new Error('offline during flip');
        }
        return {};
      },
    },
    showToast: (message, kind) => toasts1.push({ message, kind }),
  };
  globalThis.window = win1;
  try {
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(toasts2.length, 1, 'the first flush announced through the flipped window');
    assert.equal(state.dirty, true, 'the failed flush stays dirty');
    globalThis.window = win1;
    await assert.doesNotReject(() => collab.persistSnapshot());
    assert.equal(uploads, 2, 'the retry uploads exactly once more');
    assert.equal(toasts1.length, 0, 'the clean retry never announces through the first window');
    assert.equal(toasts2.length, 1, 'the clean retry never announces again');
    assert.equal(state.dirty, false, 'the retry clears dirty');
    assert.equal(state.artifact.payload.board, JSON.stringify({ strokes: [] }));
  } finally {
    restoreWindow();
  }
});
