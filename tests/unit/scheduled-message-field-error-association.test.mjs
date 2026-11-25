// Regression for scheduled-message validation a11y (WCAG 3.3.1/3.3.2/4.1.3):
// failures must be identified in text next to the offending control, flag it
// aria-invalid, link it via aria-describedby, be announced (role=alert), take
// focus and clear on correction. Scalar/attribute assertions only — happy-dom
// DOM objects are never deep-diffed (see scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.Event = win.Event;
globalThis.HTMLElement = win.HTMLElement;
const state = { toasts: [], created: [] };

globalThis.AppState = { currentChannel: { id: 'chan-1' }, currentUser: { id: 'user-1' } };
win.AppState = globalThis.AppState;
globalThis.PlexiAPI = {
  async listScheduledMessages() { return { scheduled_messages: [] }; },
  async createScheduledMessage(channelId, content, at) {
    state.created.push({ channelId, content, at });
    return { id: 's1' };
  },
  async cancelScheduledMessage() { return { success: true }; },
};
win.PlexiAPI = globalThis.PlexiAPI;
const showToast = (message, type) => { state.toasts.push({ message, type }); };
globalThis.showToast = showToast;
win.showToast = showToast;

await import('../../src/js/ui/bounded-list.js');
const scheduled = await import('../../src/js/features/scheduled.js');
await scheduled.showScheduledMessagesModal();

function openForm() {
  scheduled.showCreateScheduledMessageForm();
  return document.getElementById('create-scheduled-form');
}
const flush = () => new Promise((resolve) => { globalThis.setImmediate(resolve); });

function assertLinkedError(win, inputId, pattern, label) {
  const input = win.document.getElementById(inputId);
  const error = win.document.getElementById(`${inputId}-error`);
  assert.ok(error, `${label}: inline error must exist`);
  assert.equal(error.getAttribute('role'), 'alert', `${label}: error must be announced`);
  assert.match(error.textContent, pattern, `${label}: message must say what to fix`);
  assert.equal(error.classList.contains('field-error'), true, `${label}: error must be visible`);
  assert.equal(input.getAttribute('aria-invalid'), 'true', `${label}: field flagged invalid`);
  const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert.equal(ids.includes(error.id), true, `${label}: aria-describedby links the error`);
  assert.equal(win.document.activeElement === input, true, `${label}: focus moves to invalid field`);
}

test('empty message content gets an announced, linked, focused inline error', async () => {
  state.toasts.length = 0;
  const form = openForm();
  form.querySelector('#sched-msg-date').value = scheduled.localDateInputValue(new Date(Date.now() + 3600_000));
  form.querySelector('#sched-msg-time').value = '12:00';
  document.getElementById('submit-sched-btn').click();
  await flush();
  assertLinkedError(win, 'sched-msg-content', /message/i, 'content');
  assert.match(state.toasts.at(-1).message, /enter a message/i, 'toast parity kept');
});

test('missing date and time both get errors; focus lands on the first invalid field', async () => {
  state.toasts.length = 0;
  const form = openForm();
  form.querySelector('#sched-msg-content').value = 'hello';
  document.getElementById('submit-sched-btn').click();
  await flush();
  const date = win.document.getElementById('sched-msg-date');
  const time = win.document.getElementById('sched-msg-time');
  for (const [input, pattern] of [[date, /date/i], [time, /time/i]]) {
    const error = win.document.getElementById(`${input.id}-error`);
    assert.ok(error, `${input.id}: error exists`);
    assert.equal(error.getAttribute('role'), 'alert');
    assert.match(error.textContent, pattern);
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    assert.equal(ids.includes(error.id), true);
  }
  assert.equal(win.document.activeElement === date, true, 'first invalid field receives focus');
});

test('a too-soon time flags the date/time fields with linked errors', async () => {
  state.toasts.length = 0;
  state.created.length = 0;
  const realNow = Date.now;
  const fixedNow = new Date(2026, 10, 25, 12, 0, 0).getTime();
  Date.now = () => fixedNow;
  try {
    const form = openForm();
    form.querySelector('#sched-msg-content').value = 'soon';
    const target = new Date(fixedNow + 30_000);
    form.querySelector('#sched-msg-date').value = scheduled.localDateInputValue(target);
    form.querySelector('#sched-msg-time').value =
      `${String(target.getHours()).padStart(2, '0')}:${String(target.getMinutes()).padStart(2, '0')}`;
    document.getElementById('submit-sched-btn').click();
    await flush();
    assert.equal(state.created.length, 0);
    const date = win.document.getElementById('sched-msg-date');
    assert.equal(date.getAttribute('aria-invalid'), 'true');
    const ids = (date.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    assert.equal(ids.includes('sched-msg-date-error'), true);
    assert.equal(win.document.getElementById('sched-msg-date-error').getAttribute('role'), 'alert');
    assert.match(state.toasts.at(-1).message, /at least 1 minute/i);
  } finally {
    Date.now = realNow;
  }
});

test('correcting a field removes its inline error, aria-invalid and aria-describedby', async () => {
  state.toasts.length = 0;
  openForm();
  document.getElementById('submit-sched-btn').click();
  await flush();
  assertLinkedError(win, 'sched-msg-content', /message/i, 'content');
  const input = win.document.getElementById('sched-msg-content');
  input.value = 'a real message';
  input.dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(win.document.getElementById('sched-msg-content-error'), null);
  assert.equal(input.hasAttribute('aria-invalid'), false);
  const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert.equal(ids.includes('sched-msg-content-error'), false);
});
