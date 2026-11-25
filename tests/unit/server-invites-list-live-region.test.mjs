/**
 * The server-settings invites list is a single shared container whose contents
 * are replaced on load (Loading -> empty state / invite rows / error). It had
 * no aria-live, so those state changes were never announced, while sibling
 * lists (#members-list, #notification-list) are polite live regions. Mark the
 * container polite and keep exactly one live region for it: no role=status /
 * role=alert and no nested announcer, so the existing toast and inline error
 * announcements are not duplicated.
 *
 * Scalar / attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = { currentUser: { id: 'owner-1' } };
win.AppState = globalThis.AppState;
win.hasPermission = () => false;
win.showToast = () => {};
win.loadServers = () => {};
globalThis.loadServerIconByServerId = () => {};
globalThis.renderMenuLoading = () => '';

const { openServerSettings } = await import(
  '../../src/js/modules/servers/parts/server-settings-ui.js'
);

const SERVER = {
  id: '9001',
  name: 'Test Server',
  owner_id: 'owner-1',
  description: '',
  verification_level: 0,
  default_message_notifications: 0,
};

const open = () => {
  document.body.innerHTML = '';
  openServerSettings(SERVER);
  return document.getElementById('server-invites-list');
};

test('server-invites-list is a polite live region like its sibling lists', () => {
  const list = open();
  assert.ok(list, 'the invites list container exists');
  assert.equal(
    list.getAttribute('aria-live'),
    'polite',
    'invite load / empty / error state changes are announced politely',
  );
});

test('invites list adds no second status/alert announcer that would double-announce', () => {
  const list = open();
  assert.equal(
    list.getAttribute('role'),
    null,
    'no redundant role=status/alert on the list (matches #notification-list)',
  );
  assert.equal(
    list.querySelectorAll('[aria-live], [role="status"], [role="alert"]').length,
    0,
    'no nested live region inside the invites list',
  );
});
