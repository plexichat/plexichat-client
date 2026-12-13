// UX regression: the Server Settings AutoMod-tab "Save Rule" handler was
// the sibling left unguarded after the Overview
// (server-overview-save-in-flight), Role (role-save-in-flight-double-submit)
// and Channels-tab fixes. saveAutomodRule() awaited create/update with no
// disabled / aria-busy state, so a double click started a second write --
// for a new rule, a duplicate -- and a transport rejection propagated
// silently with no feedback. Scalar/attribute assertions only; no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = {
  currentUser: { id: 'owner-1' },
  servers: [],
  roles: { '9001': [] },
};
win.AppState = globalThis.AppState;
globalThis.showElementLoading = () => {};
const toasts = [];
win.showToast = (message, level) => toasts.push({ message, level });

const { saveAutomodRule } = await import(
  '../../src/js/modules/servers/parts/server-automod.js'
);

function setupEditor() {
  document.body.innerHTML = `
    <input id="automod-rule-name" value="Bad Word Filter">
    <div id="automod-rule-name-error"></div>
    <input id="automod-rule-priority" value="0">
    <div id="automod-priority-error"></div>
    <input id="automod-timeout-duration" value="300">
    <div id="automod-timeout-error"></div>
    <select id="automod-rule-type"><option value="keyword" selected>Keyword</option></select>
    <input id="automod-keywords" value="badword">
    <input type="checkbox" id="automod-keyword-case">
    <input type="checkbox" id="automod-keyword-whole" checked>
    <input type="checkbox" id="automod-rule-enabled" checked>
    <input type="checkbox" id="automod-rule-check-all">
    <div id="automod-rules-list"></div>
    <div id="automod-applied-roles-list"></div>
    <button type="button" id="save-automod-rule-btn">Save Rule</button>
  `;
  document.getElementById('automod-rule-type').value = 'keyword';
  return document.getElementById('save-automod-rule-btn');
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function tick() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}

test('automod rule save is busy in flight and ignores re-entrant calls', async () => {
  const btn = setupEditor();
  toasts.length = 0;
  const gate = deferred();
  let calls = 0;
  globalThis.PlexiAPI = {
    createAutomodRule: () => { calls += 1; return gate.promise; },
    updateAutomodRule: async () => { calls += 100; return {}; },
    getServerAutomodRules: async () => [],
    getRoles: async () => [],
  };

  const first = saveAutomodRule('9001');
  await tick();

  assert.equal(calls, 1, 'one save request started');
  assert.equal(btn.disabled, true, 'save button disabled in flight');
  assert.equal(btn.getAttribute('aria-busy'), 'true', 'save button aria-busy in flight');

  // A double click / programmatic dispatch must not start a second write.
  await saveAutomodRule('9001');
  await saveAutomodRule('9001');
  await tick();
  assert.equal(calls, 1, 're-entrant saves are ignored while in flight');

  gate.resolve({});
  await first;
  await tick();
  await tick();

  assert.equal(btn.disabled, false, 'save button re-enabled after settle');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after settle');
  assert.equal(
    toasts.some((t) => t.level === 'success' && t.message.includes('saved')),
    true,
    'the successful save is toasted',
  );

  // The guard is released on settle, so a later save may start again.
  // (The post-save reload resets the editor, so rebuild its fields.)
  setupEditor();
  globalThis.PlexiAPI.createAutomodRule = async () => { calls += 1; return {}; };
  await saveAutomodRule('9001');
  await tick();
  await tick();
  assert.equal(calls, 2, 'a later save is allowed after settle');
});

test('a rejected automod rule save releases the button and is toasted', async () => {
  setupEditor();
  toasts.length = 0;
  globalThis.PlexiAPI = {
    createAutomodRule: async () => { throw new Error('network down'); },
    getServerAutomodRules: async () => [],
    getRoles: async () => [],
  };

  await saveAutomodRule('9001');
  await tick();

  const btn = document.getElementById('save-automod-rule-btn');
  assert.equal(btn.disabled, false, 'save button re-enabled after a rejected save');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after a rejected save');
  assert.equal(
    toasts.some((t) => t.level === 'error' && t.message.includes('network down')),
    true,
    'the transport failure is toasted',
  );
});
