// Regression: the threads pane opens on a click on the header "Threads"
// toggle. That trigger sits outside the right-side pane in DOM order, so focus
// stayed on it and keyboard users could neither reach the thread list nor
// dismiss the pane without a long Tab tour. showThreadsPane() now lands focus
// on the pane's close control on open. Scalar/attribute assertions only --
// no happy-dom DOM deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/app' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.requestAnimationFrame = (cb) => cb();
globalThis.showToast = () => {};
window.showToast = globalThis.showToast;
globalThis.AppState = {
  currentChannel: { id: 'chan-za48' },
  currentUser: { id: 'user-za48' },
  currentServer: null,
  channels: {},
  threads: {},
};
window.AppState = globalThis.AppState;
globalThis.PlexiAPI = {
  listChannelThreads: async () => [
    { id: 't-za48', name: 'Focus thread', message_count: 1, state: 'active' },
  ],
  listArchivedThreads: async () => [],
  getThread: async () => ({ name: 'Focus thread' }),
  getThreadMessages: async () => ({ messages: [] }),
};
window.PlexiAPI = globalThis.PlexiAPI;

const appContainer = document.createElement('div');
appContainer.className = 'app-container';
document.body.appendChild(appContainer);

const { showThreadsPane } = await import('../../src/js/features/thread.js');

function setup() {
  const trigger = document.createElement('button');
  trigger.id = 'threads-btn';
  trigger.textContent = 'Threads';
  document.body.appendChild(trigger);
  trigger.focus();
  return { trigger };
}

afterEach(() => {
  document.getElementById('threads-pane')?.remove();
  document.getElementById('threads-btn')?.remove();
});

test('click on the header toggle opens the threads pane', async () => {
  const { trigger } = setup();
  assert.equal(document.activeElement === trigger, true, 'trigger focused before open');
  assert.equal(document.getElementById('threads-pane') === null, true, 'pane absent before open');
  await showThreadsPane();
  const pane = document.getElementById('threads-pane');
  assert.ok(pane, 'pane rendered on click');
  assert.equal(pane.classList.contains('open'), true, 'pane open after click');
});

test('a click-opened pane moves focus off the trigger into the pane', async () => {
  const { trigger } = setup();
  await showThreadsPane();
  const pane = document.getElementById('threads-pane');
  assert.equal(document.activeElement === trigger, false, 'focus left the header trigger');
  assert.equal(pane.contains(document.activeElement), true, 'focus is inside the opened pane');
});

test('focus lands on the pane close control so it is dismissible from the keyboard', async () => {
  setup();
  await showThreadsPane();
  const pane = document.getElementById('threads-pane');
  const close = pane.querySelector('#threads-close-btn');
  assert.ok(close, 'pane exposes a close control');
  assert.equal(document.activeElement === close, true, 'focus landed on the close control');
  close.click();
  assert.equal(pane.classList.contains('open'), false, 'focused close control dismisses the pane');
});
