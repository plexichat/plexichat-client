// UX regression: the Create/Edit Channel form handler had no in-flight
// guard and never disabled its submit button (unlike the create-server and
// join-server handlers wired right alongside it). A double-click, or Enter
// in the name field while the first create was still pending, fired a
// second window.createChannel() and created a duplicate channel.
// Scalar/boolean assertions only: no happy-dom deep diffs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const ORIGIN = 'https://plexichat.example';
let importSeq = 0;

function installGlobals(win) {
  for (const key of ['window', 'document', 'location', 'history', 'localStorage',
    'sessionStorage', 'navigator', 'Event', 'CustomEvent', 'HTMLElement']) {
    Object.defineProperty(globalThis, key, {
      value: key === 'window' ? win : win[key], writable: true, configurable: true,
    });
  }
}

function fixture(win) {
  win.document.body.innerHTML = `
    <div id="create-channel-modal"></div>
    <form id="create-channel-form">
      <input id="channel-name" type="text" value="general">
      <select id="channel-type"><option value="text" selected>Text</option><option value="voice">Voice</option></select>
      <input id="channel-topic" type="text" value="">
      <select id="channel-slowmode"></select>
      <input id="channel-slowmode-custom" type="number" value="">
      <input id="channel-receipts" type="checkbox" checked>
      <div id="channel-receipts-group"></div>
      <div id="create-channel-error" class="error-message"></div>
      <button type="submit" id="submit-channel-btn">Create Channel</button>
    </form>`;
  win.AppState = {
    currentServer: { id: 'srv-1' }, currentChannel: null, pendingAttachments: [],
  };
  globalThis.AppState = win.AppState;
  win.showToast = () => {};
  win.openModal = () => {};
  win.renderSpinner = () => '';
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

async function loadComposer() {
  importSeq += 1;
  return import(`../../src/js/app/listeners-composer.js?chandbl=${importSeq}`);
}

async function mount() {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win);
  installGlobals(win);
  const composer = await loadComposer();
  installGlobals(win);
  composer.setupComposerListeners();
  return win;
}

function dispatchSubmit(win) {
  const form = win.document.getElementById('create-channel-form');
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

test('a second channel submit while the first is in flight is ignored', async () => {
  const win = await mount();
  const gate = deferred();
  let calls = 0;
  let closes = 0;
  win.createChannel = async () => { calls += 1; return gate.promise; };
  win.updateChannel = async () => ({ id: 'c1' });
  win.closeModal = () => { closes += 1; };

  dispatchSubmit(win);
  // Button must be inert while the create is pending: a second activation
  // (double-click, or implicit submission via Enter) must not re-enter.
  dispatchSubmit(win);
  dispatchSubmit(win);
  await settle();

  const btn = win.document.getElementById('submit-channel-btn');
  assert.equal(calls, 1, 'double submit created exactly one channel request');
  assert.equal(btn.disabled, true, 'submit button disabled while create is in flight');
  assert.equal(btn.getAttribute('aria-busy'), 'true', 'submit button aria-busy while in flight');

  gate.resolve({ id: 'c99' });
  await settle();

  assert.equal(calls, 1, 'resolving the first create must not replay the ignored submits');
  assert.equal(closes, 1, 'dialog closes exactly once on success');
  assert.equal(btn.disabled, false, 'submit button re-enabled after settle');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after settle');
});

test('a failed create releases the guard so the user can retry with the typed name intact', async () => {
  const win = await mount();
  let calls = 0;
  let closes = 0;
  win.createChannel = async () => { calls += 1; return null; };
  win.updateChannel = async () => ({ id: 'c1' });
  win.closeModal = () => { closes += 1; };

  dispatchSubmit(win);
  await settle();

  const btn = win.document.getElementById('submit-channel-btn');
  assert.equal(calls, 1, 'first create attempted once');
  assert.equal(closes, 0, 'dialog stays open on failure');
  assert.equal(btn.disabled, false, 'submit button re-enabled after failure');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after failure');
  assert.equal(win.document.getElementById('channel-name').value, 'general',
    'typed channel name is preserved after failure');

  dispatchSubmit(win);
  await settle();
  assert.equal(calls, 2, 'a retry after failure reaches createChannel again');
});
