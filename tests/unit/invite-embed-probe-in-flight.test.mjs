// UX regression: after both handleInviteCode deep-link twins gained a
// per-code in-flight guard, the remaining invite probe path was
// autoRenderInviteEmbed in message-parser.js. Every bare /invite/ link
// schedules one call per placeholder, and the same link in several
// messages (or one message re-rendered during virtual-list scroll)
// issued one concurrent getInvite probe per placeholder. Concurrent
// renders of one code now share a single in-flight probe promise --
// each caller still renders its own container from the shared result
// -- different codes probe independently, and the entry is released
// when the probe settles so a later render (or a retry after a
// transport failure) probes again. Scalar assertions only; no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = { servers: [] };
win.AppState = globalThis.AppState;
globalThis.getAvatarColor = () => '#5865f2';
win.getAvatarColor = globalThis.getAvatarColor;

const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');
const { isDeadInviteParked, resetDeadInviteParking } = await import(
  '../../src/js/modules/servers/join-button-feedback.js'
);

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function tick() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}

function mkContainer(id) {
  const el = win.document.createElement('div');
  el.id = id;
  el.innerHTML = '<a href="https://plexichat.app/invite/placeholder">placeholder link</a>';
  win.document.body.appendChild(el);
  return el;
}

function installApi(getInvite) {
  const state = { probes: [] };
  win.PlexiAPI = {
    getInvite: (code) => { state.probes.push(code); return getInvite(code); },
  };
  win.joinServer = async () => true;
  resetDeadInviteParking();
  return state;
}

const VALID = { server_name: 'Srv', server_id: 's9', member_count: 3 };

test('concurrent renders of one invite code share a single probe and each renders its own container', async () => {
  const gate = deferred();
  const state = installApi(() => gate.promise);
  try {
    const first = mkContainer('invite-embed-shared-1');
    const second = mkContainer('invite-embed-shared-2');

    const a = MessageParser.autoRenderInviteEmbed('invite-embed-shared-1', 'CODE1');
    const b = MessageParser.autoRenderInviteEmbed('invite-embed-shared-2', 'CODE1');
    await tick();

    assert.deepEqual(state.probes, ['CODE1'], 'only one probe is in flight for the shared code');

    gate.resolve(VALID);
    await Promise.all([a, b]);

    assert.deepEqual(state.probes, ['CODE1'], 'no second probe after the shared probe settles');
    assert.equal(first.innerHTML.includes('>Join Server<'), true, 'the first container renders its embed');
    assert.equal(second.innerHTML.includes('>Join Server<'), true, 'the second container renders its own embed');
  } finally {
    resetDeadInviteParking();
  }
});

test('different invite codes probe independently', async () => {
  const gates = { AAA: deferred(), BBB: deferred() };
  const state = installApi((code) => gates[code].promise);
  try {
    mkContainer('invite-embed-diff-a');
    mkContainer('invite-embed-diff-b');

    const a = MessageParser.autoRenderInviteEmbed('invite-embed-diff-a', 'AAA');
    const b = MessageParser.autoRenderInviteEmbed('invite-embed-diff-b', 'BBB');
    await tick();

    assert.deepEqual(state.probes, ['AAA', 'BBB'], 'a different code is not held behind the first probe');

    gates.AAA.resolve(VALID);
    gates.BBB.resolve(VALID);
    await Promise.all([a, b]);
    assert.deepEqual(state.probes, ['AAA', 'BBB'], 'each code probes exactly once');
  } finally {
    resetDeadInviteParking();
  }
});

test('the shared probe entry is released after settling, including after a transport failure', async () => {
  let mode = 'throw';
  const state = installApi(async () => {
    if (mode === 'throw') throw new Error('network down');
    return VALID;
  });
  try {
    mkContainer('invite-embed-retry-1');
    mkContainer('invite-embed-retry-2');

    await Promise.all([
      MessageParser.autoRenderInviteEmbed('invite-embed-retry-1', 'CODE9'),
      MessageParser.autoRenderInviteEmbed('invite-embed-retry-2', 'CODE9'),
    ]);
    assert.deepEqual(state.probes, ['CODE9'], 'concurrent renders share the failing probe too');

    mode = 'ok';
    const retry = mkContainer('invite-embed-retry-3');
    await MessageParser.autoRenderInviteEmbed('invite-embed-retry-3', 'CODE9');

    assert.deepEqual(state.probes, ['CODE9', 'CODE9'], 'a later render probes again once the failure settled');
    assert.equal(retry.innerHTML.includes('>Join Server<'), true, 'the retry renders the embed');
  } finally {
    resetDeadInviteParking();
  }
});

test('a shared definitive refusal probes once and parks the code for later renders', async () => {
  const gate = deferred();
  const state = installApi(() => gate.promise);
  try {
    mkContainer('invite-embed-dead-1');
    mkContainer('invite-embed-dead-2');

    const a = MessageParser.autoRenderInviteEmbed('invite-embed-dead-1', 'DEAD1');
    const b = MessageParser.autoRenderInviteEmbed('invite-embed-dead-2', 'DEAD1');
    await tick();
    assert.deepEqual(state.probes, ['DEAD1'], 'one probe for the concurrent renders');

    gate.resolve({ error: { code: 'invite_expired', message: 'Invite expired' } });
    await Promise.all([a, b]);

    assert.deepEqual(state.probes, ['DEAD1'], 'the refusal is probed exactly once');
    assert.equal(isDeadInviteParked('DEAD1'), true, 'the shared refusal parks the code');

    mkContainer('invite-embed-dead-3');
    await MessageParser.autoRenderInviteEmbed('invite-embed-dead-3', 'DEAD1');
    assert.deepEqual(state.probes, ['DEAD1'], 'a later render of the parked code does not re-probe');
  } finally {
    resetDeadInviteParking();
  }
});
