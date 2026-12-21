/**
 * UX regression: the Scheduled Messages dialog is retained, and its inline
 * create form builds its inline errors dynamically (`.field-error` nodes with
 * role=alert created on a refused submit). openModal()'s central sweep only
 * registers `.error-message[id]` nodes, so on the next open the stale copy,
 * aria-invalid and aria-describedby links were still presented. Attribute
 * assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.Event = win.Event;
globalThis.HTMLElement = win.HTMLElement;

globalThis.AppState = { currentChannel: { id: 'chan-1' }, currentUser: { id: 'user-1' } };
win.AppState = globalThis.AppState;
globalThis.PlexiAPI = {
  async listScheduledMessages() { return { scheduled_messages: [] }; },
  async createScheduledMessage() { return { id: 's1' }; },
  async cancelScheduledMessage() { return { success: true }; },
};
win.PlexiAPI = globalThis.PlexiAPI;
const showToast = () => {};
globalThis.showToast = showToast;
win.showToast = showToast;

await import('../../src/js/ui/bounded-list.js');
const scheduled = await import('../../src/js/features/scheduled.js');

const flush = () => new Promise((resolve) => { globalThis.setImmediate(resolve); });

test('reopening the Scheduled Messages dialog clears the create form errors', async () => {
  await scheduled.showScheduledMessagesModal();
  scheduled.showCreateScheduledMessageForm();
  document.getElementById('submit-sched-btn').click();
  await flush();

  const content = document.getElementById('sched-msg-content');
  const error = document.getElementById('sched-msg-content-error');
  assert.ok(error, 'precondition: a refused submit creates the inline error');
  assert.match(error.textContent, /message/i, 'precondition: the reason is shown');
  assert.equal(content.getAttribute('aria-invalid'), 'true', 'precondition: field flagged');
  assert.equal(
    (content.getAttribute('aria-describedby') || '').split(/\s+/).includes(error.id),
    true,
    'precondition: error linked',
  );

  win.closeModal('scheduled-messages-modal');
  await scheduled.showScheduledMessagesModal();

  assert.equal(error.textContent, '', 'reopened dialog must not keep stale error copy');
  assert.equal(content.hasAttribute('aria-invalid'), false,
    'reopened dialog must not keep aria-invalid');
  assert.equal(
    (content.getAttribute('aria-describedby') || '').split(/\s+/).includes(error.id),
    false,
    'reopened dialog must drop the stale error link',
  );
});
