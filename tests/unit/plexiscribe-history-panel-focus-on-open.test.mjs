// A11Y regression: the PlexiScribe revision-history side panel is opened by a
// click on the toolbar "History" button. That trigger sits outside the panel in
// DOM order, so focus stayed on it and keyboard users could neither reach the
// panel's controls nor dismiss it without a long Tab tour. renderHistoryPanel()
// now lands focus on the panel's Close control on open.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/suite/plexiscribe' });
globalThis.window = window;
globalThis.document = window.document;

const { createHistoryUi } = await import(
  '../../src/js/plexiscribe/history-ui.js'
);

function setup() {
  const ui = createHistoryUi({ state: { artifactId: 'a1' }, restoreDocument() {} });
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.textContent = 'History';
  document.body.appendChild(trigger);
  trigger.focus();
  return { ui, trigger };
}

afterEach(() => { document.body.innerHTML = ''; });

test('click-opened revision-history panel mounts as a named side panel', () => {
  const { ui, trigger } = setup();
  assert.equal(document.activeElement === trigger, true, 'trigger focused before open');
  ui.renderHistoryPanel([]);
  const panel = document.getElementById('plexiscribe-history-panel');
  assert.ok(panel, 'panel is mounted');
  assert.equal(panel.getAttribute('role'), 'complementary', 'panel is a complementary side panel');
  assert.equal(panel.getAttribute('aria-label'), 'Revision history', 'panel has an accessible name');
});

test('click-opened panel moves focus off the trigger into the panel', () => {
  const { ui, trigger } = setup();
  ui.renderHistoryPanel([]);
  const panel = document.getElementById('plexiscribe-history-panel');
  assert.equal(document.activeElement === trigger, false, 'focus left the toolbar trigger');
  assert.equal(panel.contains(document.activeElement), true, 'focus is inside the opened panel');
});

test('focus lands on the Close control so the panel is keyboard dismissible', () => {
  const { ui } = setup();
  ui.renderHistoryPanel([]);
  const panel = document.getElementById('plexiscribe-history-panel');
  const close = panel.querySelector('[aria-label="Close version history"]');
  assert.ok(close, 'panel exposes a Close control');
  assert.equal(document.activeElement === close, true, 'focus landed on the Close control');
  close.click();
  assert.equal(document.getElementById('plexiscribe-history-panel'), null, 'focused Close dismisses the panel');
});
