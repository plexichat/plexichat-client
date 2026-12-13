// UX regression: the in-flight invite probe was shared only inside
// autoRenderInviteEmbed (message-parser.js had a private per-code map),
// while the handleInviteCode deep-link twins probed through their own
// direct PlexiAPI.getInvite calls. An embed render and a deep-link
// handling for the same code in flight at the same time -- a message
// preview rendering while the startup deep link resolves, in either
// order -- each spent their own probe. All three probe call sites now
// share one per-code in-flight probe via getSharedInviteProbe in
// join-button-feedback.js (keyed by the normalized code, released on
// settle): each caller still acts on the shared result (renders its
// own embed, confirms once, redeems once), different codes still probe
// independently across paths, and a lookup after the shared probe
// settles probes again. Scalar assertions only; no happy-dom DOM
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = { servers: [], channels: {} };
win.AppState = globalThis.AppState;
globalThis.getAvatarColor = () => '#5865f2';
win.getAvatarColor = globalThis.getAvatarColor;

const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');
const { handleInviteCode: fromActions } = await import(
  '../../src/js/modules/servers/server-actions.js'
);
const { handleInviteCode: fromParts } = await import(
  '../../src/js/modules/servers/parts/server-unread-create.js'
);
const {
  resetDeadInviteParking,
  resetSharedInviteProbes,
} = await import('../../src/js/modules/servers/join-button-feedback.js');

function deferred() {
  let resolve;
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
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
  const state = { probes: [], confirms: 0, redeems: [], toasts: [] };
  const api = {
    getInvite: (code) => { state.probes.push(code); return getInvite(code); },
  };
  // The embed probes through window.PlexiAPI; the deep-link twins probe
  // through the bare PlexiAPI global. Both read the same stub.
  win.PlexiAPI = api;
  globalThis.PlexiAPI = api;
  globalThis.confirm = () => { state.confirms += 1; return true; };
  win.confirm = globalThis.confirm;
  win.showToast = (message, level) => state.toasts.push({ message, level });
  win.joinServer = async (code) => { state.redeems.push(code); return { server_id: 's9' }; };
  resetDeadInviteParking();
  resetSharedInviteProbes();
  return state;
}

const VALID = { server_name: 'Srv', server_id: 's9', member_count: 3 };

test('an embed render in flight shares its probe with the server-actions deep link', async () => {
  const gate = deferred();
  const state = installApi(() => gate.promise);
  try {
    const container = mkContainer('invite-xpath-embed-first');

    const embed = MessageParser.autoRenderInviteEmbed('invite-xpath-embed-first', 'SHARED1');
    const deepLink = fromActions('https://plexichat.example/invite/SHARED1');
    await tick();

    assert.deepEqual(state.probes, ['SHARED1'], 'one probe across the embed and deep-link paths');

    gate.resolve(VALID);
    await Promise.all([embed, deepLink]);

    assert.deepEqual(state.probes, ['SHARED1'], 'no second probe after the shared probe settles');
    assert.equal(container.innerHTML.includes('>Join Server<'), true, 'the embed renders from the shared result');
    assert.equal(state.confirms, 1, 'the deep link still confirms exactly once');
    assert.deepEqual(state.redeems, ['SHARED1'], 'the deep link still redeems exactly once');
  } finally {
    resetDeadInviteParking();
    resetSharedInviteProbes();
  }
});

test('a deep-link handling in flight shares its probe with an embed render', async () => {
  const gate = deferred();
  const state = installApi(() => gate.promise);
  try {
    const container = mkContainer('invite-xpath-deeplink-first');

    const deepLink = fromParts('SHARED2');
    const embed = MessageParser.autoRenderInviteEmbed('invite-xpath-deeplink-first', 'SHARED2');
    await tick();

    assert.deepEqual(state.probes, ['SHARED2'], 'one probe across the deep-link and embed paths');

    gate.resolve(VALID);
    await Promise.all([embed, deepLink]);

    assert.deepEqual(state.probes, ['SHARED2'], 'no second probe after the shared probe settles');
    assert.equal(container.innerHTML.includes('>Join Server<'), true, 'the embed renders from the shared result');
    assert.equal(state.confirms, 1, 'the deep link still confirms exactly once');
    assert.deepEqual(state.redeems, ['SHARED2'], 'the deep link still redeems exactly once');
  } finally {
    resetDeadInviteParking();
    resetSharedInviteProbes();
  }
});

test('different codes probe independently across paths, and a settled code probes again', async () => {
  const gates = { EMBED1: deferred(), LINK1: deferred(), AGAIN1: deferred() };
  const state = installApi((code) => gates[code] ? gates[code].promise : Promise.resolve(VALID));
  try {
    mkContainer('invite-xpath-diff-embed');

    const embed = MessageParser.autoRenderInviteEmbed('invite-xpath-diff-embed', 'EMBED1');
    const deepLink = fromActions('LINK1');
    await tick();

    assert.deepEqual(state.probes, ['EMBED1', 'LINK1'], 'a different code is not held behind the other path probe');

    gates.EMBED1.resolve(VALID);
    gates.LINK1.resolve(VALID);
    await Promise.all([embed, deepLink]);
    assert.deepEqual(state.redeems, ['LINK1'], 'only the deep-linked code redeems');

    const retry = mkContainer('invite-xpath-diff-retry');
    const again = MessageParser.autoRenderInviteEmbed('invite-xpath-diff-retry', 'AGAIN1');
    await tick();
    assert.deepEqual(state.probes, ['EMBED1', 'LINK1', 'AGAIN1'], 'a lookup after settle probes again');
    gates.AGAIN1.resolve(VALID);
    await again;
    assert.equal(retry.innerHTML.includes('>Join Server<'), true, 'the later render still renders its embed');
  } finally {
    resetDeadInviteParking();
    resetSharedInviteProbes();
  }
});
