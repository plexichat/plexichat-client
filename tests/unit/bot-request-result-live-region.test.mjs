/**
 * A11y regression: the "Request a Bot" form's inline result element
 * (#bot-request-result) is the only feedback for the async createBotRequest
 * round-trip ("Request submitted successfully!" / "Error: ..."). It used to be
 * a plain <div class="settings-hint"> with no live-region semantics, so the
 * outcome of the async submission was never announced to screen readers.
 * It is now a polite status region. Scalar / attribute assertions only;
 * no happy-dom DOM deep-diff.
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

function open() {
  document.body.innerHTML = '';
  openServerSettings(SERVER);
  return document.getElementById('bot-request-result');
}

test('bot-request-result announces async form outcome as a polite status', () => {
  const result = open();
  assert.ok(result, 'the bot-request result element exists');
  assert.equal(result.getAttribute('role'), 'status');
  assert.equal(result.getAttribute('aria-live'), 'polite');
});

test('bot-request-result adds no nested or duplicate announcer', () => {
  const result = open();
  assert.equal(
    result.querySelectorAll('[aria-live], [role="status"], [role="alert"]').length,
    0,
    'exactly one live region, no nested status/alert nodes',
  );
});
