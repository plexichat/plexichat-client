/**
 * The server-settings tab rail is a <nav> landmark. Repeated landmarks need
 * distinct accessible names; without one, assistive tech announces only
 * "navigation" with no way to identify it. Scalar attribute assertions only.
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

test('server settings navigation landmark exposes a non-empty accessible name', () => {
  document.body.innerHTML = '';
  openServerSettings(SERVER);
  const nav = document.querySelector('.server-settings-nav');
  assert.ok(nav, 'server settings nav landmark is rendered');
  const label = nav.getAttribute('aria-label');
  assert.ok(label && label.trim().length > 0, 'nav landmark has a non-empty aria-label');
  assert.match(label, /settings/i, 'accessible name identifies the settings navigation');
});
