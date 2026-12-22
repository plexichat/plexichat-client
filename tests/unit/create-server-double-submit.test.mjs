// UX regression: the Create Server form handler disabled its submit button but
// had no re-entry guard of its own. Disabling a button does not stop implicit
// form submission (Enter in the name field) or a programmatic submit, so a
// second submit while the first create was still pending called
// window.createServer() again -- creating a duplicate server (and applying the
// template channels twice). The sibling Create Channel handler below it already
// carries a `channelSubmitInFlight` guard for exactly this reason.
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
    <div id="create-server-modal"></div>
    <form id="create-server-form">
      <input id="server-name" type="text" value="Team">
      <input id="server-description" type="text" value="">
      <div class="server-templates" role="radiogroup">
        <label><input type="radio" name="server-template" value="blank" checked> Blank</label>
        <label><input type="radio" name="server-template" value="business"> Business</label>
      </div>
      <div id="create-server-error" class="error-message"></div>
      <button type="submit">Create Server</button>
    </form>`;
  win.AppState = { currentServer: null, currentChannel: null, pendingAttachments: [] };
  globalThis.AppState = win.AppState;
  win.showToast = () => {};
  win.closeModal = () => {};
  win.openModal = () => {};
  win.renderSpinner = () => '';
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

async function mount() {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win);
  installGlobals(win);
  importSeq += 1;
  const composer = await import(`../../src/js/app/listeners-composer.js?csdbl=${importSeq}`);
  installGlobals(win);
  composer.setupComposerListeners();
  return win;
}

function dispatchSubmit(win) {
  const form = win.document.getElementById('create-server-form');
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

test('a second server submit while the first is in flight is ignored', async () => {
  const win = await mount();
  const gate = deferred();
  let calls = 0;
  let closes = 0;
  win.createServer = async () => { calls += 1; return gate.promise; };
  win.closeModal = () => { closes += 1; };

  dispatchSubmit(win);
  // Button must be inert while the create is pending: a second activation
  // (double-click, or implicit submission via Enter) must not re-enter.
  dispatchSubmit(win);
  dispatchSubmit(win);
  await settle();

  const btn = win.document.querySelector('#create-server-form button[type="submit"]');
  assert.equal(calls, 1, 'double submit created exactly one server request');
  assert.equal(btn.disabled, true, 'submit button disabled while create is in flight');
  assert.equal(btn.getAttribute('aria-busy'), 'true', 'submit button aria-busy while in flight');

  gate.resolve({ id: 's1' });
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
  win.createServer = async () => { calls += 1; return null; };
  win.closeModal = () => { closes += 1; };

  dispatchSubmit(win);
  await settle();

  const btn = win.document.querySelector('#create-server-form button[type="submit"]');
  assert.equal(calls, 1, 'first create attempted once');
  assert.equal(closes, 0, 'dialog stays open on failure');
  assert.equal(btn.disabled, false, 'submit button re-enabled after failure');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after failure');
  assert.equal(win.document.getElementById('server-name').value, 'Team',
    'typed server name is preserved after failure');

  dispatchSubmit(win);
  await settle();
  assert.equal(calls, 2, 'a retry after failure reaches createServer again');
});
