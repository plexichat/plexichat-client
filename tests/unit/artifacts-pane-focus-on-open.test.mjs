// Regression: the artifacts right-side drawer is opened by a click on the
// chat-header "Artifacts" toggle. That trigger sits outside the drawer in DOM
// order, so focus stayed on it and keyboard users could neither reach the
// drawer's filters/search nor dismiss it without a long Tab tour of the page.
// togglePane() now lands focus on the drawer's close control on open.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/app' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.DOMParser = win.DOMParser;
globalThis.AppState = {
  currentChannel: { channel_type: 'text' },
  currentUser: { id: 'u1' },
};
win.AppState = globalThis.AppState;
win.hasPermission = () => false;
win.showToast = () => {};
win.PlexiAPI = {
  request: async () => ({ error: { message: 'offline' } }),
  getArtifacts: async () => ({ items: [] }),
};

const { ArtifactsPane } = await import('../../src/js/artifacts.js');

function setup() {
  document.body.innerHTML =
    '<button id="artifacts-toggle-btn">Artifacts</button>' +
    '<aside id="artifacts-pane" class="hidden" aria-label="Artifacts">' +
      '<button id="artifacts-new-btn" class="hidden">New</button>' +
      '<button id="artifacts-close-btn" aria-label="Close artifacts pane">×</button>' +
      '<input id="artifacts-search" aria-label="Search artifacts" />' +
    '</aside>';
  const trigger = document.getElementById('artifacts-toggle-btn');
  trigger.addEventListener('click', () => ArtifactsPane.togglePane());
  document.getElementById('artifacts-close-btn').addEventListener('click', () => ArtifactsPane.togglePane());
  trigger.focus();
  return { trigger, pane: document.getElementById('artifacts-pane') };
}

function click(el) {
  el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
}

afterEach(() => { document.body.innerHTML = ''; });

test('click on the chat-header toggle opens the artifacts drawer', () => {
  const { trigger, pane } = setup();
  assert.equal(document.activeElement === trigger, true, 'trigger focused before open');
  assert.equal(pane.classList.contains('hidden'), true, 'drawer hidden before open');
  click(trigger);
  assert.equal(pane.classList.contains('hidden'), false, 'drawer opened on click');
});

test('a click-opened drawer moves focus off the trigger into the drawer', () => {
  const { trigger, pane } = setup();
  click(trigger);
  assert.equal(document.activeElement === trigger, false, 'focus left the header trigger');
  assert.equal(pane.contains(document.activeElement), true, 'focus is inside the opened drawer');
});

test('focus lands on the drawer close control so it is dismissible from the keyboard', () => {
  const { pane } = setup();
  click(document.getElementById('artifacts-toggle-btn'));
  const close = document.getElementById('artifacts-close-btn');
  assert.ok(close, 'drawer exposes a close control');
  assert.equal(document.activeElement === close, true, 'focus landed on the close control');
  click(close);
  assert.equal(pane.classList.contains('hidden'), true, 'focused close control dismisses the drawer');
});
