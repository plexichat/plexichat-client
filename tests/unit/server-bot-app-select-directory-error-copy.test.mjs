// Regression: loadServerBots() rebuilds #bot-request-app-select from the bot
// directory, but a FAILED directory fetch produced exactly the same select as
// a genuinely empty directory: one "Select an application..." placeholder and
// no options. A transport failure or 5xx therefore read as "no applications
// exist", and clicking Request Bot answered "Please select an application."
// with nothing to select. The placeholder must name the failure; an empty
// directory keeps the normal prompt.
//
// Scalar/boolean assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// Observable stand-in for the global loader decoration: replaces the list
// copy with the loading message, like the real showElementLoading does.
globalThis.showElementLoading = (el, message) => { if (el) el.textContent = message; };
window.showElementLoading = globalThis.showElementLoading;

const A = 'srv-a';

globalThis.AppState = window.AppState = {
  currentUser: { id: 'user-a' },
  currentServer: { id: A },
};

globalThis.confirm = () => false;
window.showToast = () => {};
globalThis.PlexiAPI = window.PlexiAPI = {};

// bounded-list.js publishes the keyed renderer the bot lists paint through.
await import('../../src/js/ui/bounded-list.js');
const { loadServerBots } = await import(
  '../../src/js/modules/servers/parts/server-extras.js'
);

window.BoundedList.render = () => {};
window.BoundedList.dispose = () => {};

function reset() {
  AppState.currentUser = { id: 'user-a' };
  AppState.currentServer = { id: A };
  document.body.innerHTML = `
    <div id="server-bots-list"></div>
    <div id="server-bot-requests-list"></div>
    <select id="bot-request-app-select">
      <option value="">Select an application...</option>
    </select>
  `;
}

function installApi(getBotDirectory) {
  globalThis.PlexiAPI = window.PlexiAPI = {
    getApprovedBots: async () => [],
    getBotRequests: async () => [],
    getBotDirectory,
  };
}

const select = () => document.getElementById('bot-request-app-select');

test('a failed directory load names the failure instead of looking empty', async () => {
  reset();
  installApi(async () => ({ error: { message: 'boom' } }));

  await loadServerBots(A);

  const options = [...select().options];
  assert.equal(options.length, 1, 'only one placeholder option remains');
  assert.equal(options[0].value, '', 'the placeholder keeps the empty value');
  assert.match(
    options[0].textContent,
    /Could not load applications/,
    'the placeholder must report the failed load, not invite a choice that cannot be made',
  );
});

test('a genuinely empty directory keeps the normal prompt', async () => {
  reset();
  installApi(async () => ({ bots: [] }));

  await loadServerBots(A);

  const options = [...select().options];
  assert.equal(options.length, 1, 'a directory with no apps still shows the placeholder');
  assert.match(
    options[0].textContent,
    /Select an application/,
    'an empty directory is not an error and keeps the ordinary prompt',
  );
});

test('a rejecting directory load paints the failure before it propagates', async () => {
  reset();
  installApi(async () => { throw new Error('directory boom'); });

  // Transport failures reject rather than resolving {error}; that contract is
  // preserved, but the select must still explain itself.
  await assert.rejects(loadServerBots(A), /directory boom/);

  assert.match(
    select().options[0].textContent,
    /Could not load applications/,
    'a rejected directory load is not an empty directory either',
  );
});
