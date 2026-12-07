// Regression: a thrown PATCH (transport failure / aborted request / throwing
// API stub) used to reject MessageState.editMessage with no toast. The composer
// submit handler has no catch around editMessage, so the save failed silently
// and the in-flight edit looked lost. The edit must now surface an announced
// error and resolve null so the composer keeps its buffer and idle state for a
// retry. Plain stubs + scalar assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

const toasts = [];
const patches = [];

globalThis.window = {
  showToast: (message, type) => { toasts.push({ message, type }); },
};
globalThis.showToast = globalThis.window.showToast;
globalThis.AppState = {
  currentUser: { id: 'me' },
  currentChannel: { id: 'c1' },
  messages: { c1: [{ id: 'm1', content: 'old', created_at: 1 }] },
};
globalThis.PlexiAPI = {
  editMessage: (channelId, messageId, content, expectedEditedAt) => {
    patches.push({ channelId, messageId, content, expectedEditedAt });
    return Promise.reject(new Error('network down'));
  },
};

await import('../../src/js/modules/messages/message-state.js');
const MessageState = globalThis.window.MessageState;

test('a thrown edit announces the error and restores retry state', async () => {
  const result = await MessageState.editMessage('m1', 'new text');

  assert.equal(result, null, 'a failed save signals failure so the composer keeps the edit buffer');
  assert.equal(patches.length, 1, 'the PATCH was attempted once');
  assert.equal(patches[0].content, 'new text', 'the edit content reached the API');
  const announced = toasts.find((t) => t.type === 'error' && /network down/.test(t.message));
  assert.ok(announced, 'the thrown error is surfaced through the announced error toast');
  assert.equal(announced.type, 'error', 'the toast is assertive error feedback');
  assert.equal(MessageState._editing.size, 0, 'the guard is released so the edit can be retried');
});
