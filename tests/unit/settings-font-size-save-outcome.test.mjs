// Regression: dragging the font-size slider on the settings page used to toast
// "Font size updated" immediately on `change`, because the debounced cloud
// write was only *created* 300 ms later inside a setTimeout. The `change`
// event fires as soon as the slider is released, well before that timer, so
// the handler saw no pending write and reported success unconditionally. If the
// server then refused the value, nobody reverted the control: the UI showed a
// saved font size the account had rejected.
//
// The canonical syncSettingToCloud() writer already debounces and returns a
// promise for the real write outcome, so the input handler must create that
// promise synchronously and the change handler must await it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/settings' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.CustomEvent = win.CustomEvent;
globalThis.Event = win.Event;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Node = win.Node;
win.AppState = { currentUser: null };
globalThis.AppState = win.AppState;

const toasts = [];
win.showToast = (message, type) => toasts.push({ message, type });

// A refused value: code 400 is a real server refusal, which the canonical
// writer reports as { ok: false } so the caller reverts the optimistic change.
let setCalls = 0;
win.PlexiAPI = {
  setSetting: async (key, value) => {
    setCalls += 1;
    assert.equal(key, 'font_size');
    assert.equal(value, '16');
    return { error: { code: 400, message: 'invalid font size' } };
  },
};

document.body.innerHTML = `
  <input type="range" id="font-size" min="12" max="20" value="14">
  <span id="font-size-value">14px</span>
`;
win.localStorage.setItem('plexichat-font-size', '14');

const { setupTheme } = await import('../../src/js/settings/appearance/index.js');
setupTheme();

test('font-size change awaits the real cloud write and reverts a refused value', async () => {
  const slider = document.getElementById('font-size');
  const valueLabel = document.getElementById('font-size-value');
  toasts.length = 0;

  slider.value = '16';
  slider.dispatchEvent(new win.Event('input', { bubbles: true }));
  // Local preview is instant and the local mirror is updated on input.
  assert.equal(valueLabel.textContent, '16px');
  assert.equal(win.localStorage.getItem('plexichat-font-size'), '16');

  // `change` fires as soon as the slider is released, before any local
  // debounce could have created the cloud-write promise.
  slider.dispatchEvent(new win.Event('change', { bubbles: true }));

  // Wait past both the (removed) local debounce and the canonical 1s debounce.
  await new Promise((resolve) => setTimeout(resolve, 1500));

  assert.ok(setCalls >= 1, 'the chosen font size must actually be sent to the cloud');
  assert.ok(
    toasts.some((t) => t.type === 'error' && /Failed to update font size/.test(t.message)),
    'a refused font size must be reported as a failure, not a false success: '
      + JSON.stringify(toasts),
  );
  assert.ok(
    !toasts.some((t) => t.type === 'success' && /Font size updated/.test(t.message)),
    'no success toast may be shown for a value the server refused',
  );
  assert.equal(win.localStorage.getItem('plexichat-font-size'), '14', 'refused value must be reverted locally');
  assert.equal(
    document.documentElement.style.getPropertyValue('--font-size-base'),
    '14px',
    'refused value must be reverted in the live CSS custom property',
  );
});
