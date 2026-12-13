// UX regression: the Create/Edit Channel slowmode field is a preset <select>
// plus a custom number input. When a preset is chosen the custom input is only
// hidden with a CSS class -- but a control hidden with CSS is still a candidate
// for native constraint validation. After typing an out-of-range custom value
// and switching back to a preset, the hidden input kept its min/max violation
// and the browser silently refused to submit the form: the invalid control
// cannot be focused or have its bubble shown, so the Create button appeared to
// do nothing. A hidden input must be disabled (barred from validation) while
// keeping its value for when Custom is selected again.
// Scalar/attribute assertions only: no happy-dom DOM deep diffs.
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
      <div class="form-group" id="slowmode-group">
        <select id="channel-slowmode"></select>
        <input id="channel-slowmode-custom" type="number" min="0" max="21600" value="">
      </div>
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

async function mount() {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win);
  installGlobals(win);
  importSeq += 1;
  const composer = await import(
    `../../src/js/app/listeners-composer.js?slowmodecustom=${importSeq}`
  );
  installGlobals(win);
  composer.setupComposerListeners();
  return win;
}

function choose(win, value) {
  const select = win.document.getElementById('channel-slowmode');
  select.value = value;
  select.dispatchEvent(new win.Event('change', { bubbles: true }));
}

test('hiding the custom slowmode input disables it', async () => {
  const win = await mount();
  const custom = win.document.getElementById('channel-slowmode-custom');

  choose(win, 'custom');
  assert.equal(custom.classList.contains('hidden'), false, 'Custom reveals the input');
  assert.equal(custom.disabled, false, 'the visible custom input stays enabled');

  // A value outside min/max that the user typed before changing their mind.
  custom.value = '99999';

  choose(win, '5');
  assert.equal(custom.classList.contains('hidden'), true, 'a preset hides the input');
  assert.equal(custom.disabled, true,
    'a hidden input must be barred from native constraint validation');
});

test('switching back to Custom re-enables the input and keeps its value', async () => {
  const win = await mount();
  const custom = win.document.getElementById('channel-slowmode-custom');

  choose(win, 'custom');
  custom.value = '42';
  choose(win, '30');
  choose(win, 'custom');

  assert.equal(custom.disabled, false, 'Custom enables the input again');
  assert.equal(custom.classList.contains('hidden'), false, 'Custom shows the input again');
  assert.equal(custom.value, '42', 'the typed value is preserved while it was hidden');
});

test('hiding the slowmode group for a voice channel disables the custom input', async () => {
  const win = await mount();
  const type = win.document.getElementById('channel-type');
  const custom = win.document.getElementById('channel-slowmode-custom');

  choose(win, 'custom');
  assert.equal(custom.disabled, false, 'custom is active for a text channel');

  type.value = 'voice';
  type.dispatchEvent(new win.Event('change', { bubbles: true }));
  assert.equal(custom.disabled, true,
    'the hidden slowmode group must not leave a validated control');

  type.value = 'text';
  type.dispatchEvent(new win.Event('change', { bubbles: true }));
  assert.equal(custom.disabled, false, 'showing the group restores the custom input');
});

test('editing a voice channel does not overwrite its stored slowmode', async () => {
  const win = await mount();
  const form = win.document.getElementById('create-channel-form');
  form.dataset.editId = 'chan-1';
  const type = win.document.getElementById('channel-type');
  type.value = 'voice';
  type.dispatchEvent(new win.Event('change', { bubbles: true }));
  choose(win, 'custom');
  win.document.getElementById('channel-slowmode-custom').value = '99999';

  let payload;
  win.updateChannel = async (id, data) => { payload = data; return { id }; };
  win.closeModal = () => {};

  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.ok(payload, 'the edit was submitted');
  assert.equal('slowmode_seconds' in payload, false,
    'the hidden slowmode value must not overwrite the stored one');
});
