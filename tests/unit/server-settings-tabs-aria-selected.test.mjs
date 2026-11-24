/**
 * The server-settings modal's tab rail is a navigation: exactly one
 * `.settings-tab` is current at a time, marked with the `.active` class. That
 * visual-only state left screen reader users with no way to tell which
 * settings panel they were in. The active tab must expose aria-selected, and
 * the state must follow the class on both click navigation and modal reopen.
 *
 * Scalar / boolean assertions only; no happy-dom DOM deep-diff.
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

const tabs = () => [...document.querySelectorAll('.settings-tab')];
const selected = () => tabs().filter((t) => t.getAttribute('aria-selected') === 'true');
const tabFor = (name) => tabs().find((t) => t.dataset.tab === name);

test('opening server settings exposes exactly one aria-selected tab', () => {
  document.body.innerHTML = '';
  openServerSettings(SERVER);

  assert.equal(selected().length, 1, 'exactly one tab exposes aria-selected=true');
  assert.equal(tabFor('overview').getAttribute('aria-selected'), 'true', 'overview starts selected');
  assert.equal(tabFor('roles').getAttribute('aria-selected'), 'false', 'inactive tab is not selected');
});

test('clicking a settings tab moves aria-selected, and reopening resets it', () => {
  document.body.innerHTML = '';
  openServerSettings(SERVER);

  tabFor('delete').dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));

  assert.equal(tabFor('delete').classList.contains('active'), true, 'clicked tab is visually active');
  assert.equal(tabFor('delete').getAttribute('aria-selected'), 'true', 'clicked tab is selected');
  assert.equal(tabFor('overview').getAttribute('aria-selected'), 'false', 'previous tab is deselected');
  assert.equal(selected().length, 1, 'still exactly one selected tab');

  // Reopening resets the active tab to overview; aria state must follow.
  openServerSettings(SERVER);
  assert.equal(tabFor('overview').classList.contains('active'), true, 'overview is active again');
  assert.equal(tabFor('overview').getAttribute('aria-selected'), 'true', 'overview selected again');
  assert.equal(tabFor('delete').getAttribute('aria-selected'), 'false', 'previous tab deselected on reopen');
});
