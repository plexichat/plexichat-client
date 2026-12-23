// Regression: a PATCH edit response that lands after a channel switch ran
// cancelEdit() against whatever composer was current. The switch had already
// cleared the old edit marker and restored the new channel's draft, so the
// late response wiped that draft (and any edit the user had started there) and
// announced the save in a channel it did not belong to. The response belongs
// to the channel that issued it: it may update that channel's message state,
// but it must never touch another channel's composer, draft or edit state.
// Success, 409 conflict and error paths. Scalar/boolean/text assertions only
// -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const AppState = {
  currentUser: { id: 'me' },
  currentChannel: { id: 'channel-a', channel_type: 'text' },
  messages: {},
  pendingAttachments: [], replyingTo: null, editingMessage: null,
};
globalThis.AppState = AppState;
win.AppState = AppState;

let toasts = [];
win.showToast = (message, type) => { toasts.push({ message, type }); };
globalThis.showToast = win.showToast;

await import('../../src/js/modules/messages/message-state.js');
const MessageState = win.MessageState;

// messages.js owns the composer/edit UI, but its bridge bails out unless the
// message module targets exist.
win.MessageUI = {};
win.MessageScroller = {};
await import('../../src/js/messages.js');

const A = 'channel-a';
const B = 'channel-b';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function resetApp() {
  toasts = [];
  AppState.currentChannel = { id: A, channel_type: 'text' };
  AppState.editingMessage = null;
  AppState.messages = {
    [A]: [{ id: 'm1', channel_id: A, content: 'old a', created_at: 1, edited_at: null }],
    [B]: [{ id: 'm2', channel_id: B, content: 'old b', created_at: 2, edited_at: null }],
  };
  win.document.body.innerHTML =
    '<div id="message-input-container">' +
      '<form id="message-form"><textarea id="message-input"></textarea></form>' +
    '</div>';
}

function composer() {
  return win.document.getElementById('message-input');
}

function startEditInA() {
  win.startEditMessage({ id: 'm1', channel_id: A, content: 'old a' });
  composer().value = 'my edit';
}

// Mimic selectChannel()'s composer handoff: repaint the shared textarea with
// the incoming channel's draft, drop the outgoing edit marker, clear the edit
// state and remove its indicator/form class.
function switchToB({ startEdit = false } = {}) {
  AppState.currentChannel = { id: B, channel_type: 'text' };
  const input = composer();
  input.value = 'draft in b';
  delete input.dataset.editId;
  AppState.editingMessage = null;
  win.document.querySelector('.edit-indicator')?.remove();
  win.document.getElementById('message-form')?.classList.remove('editing');
  if (startEdit) {
    win.startEditMessage({ id: 'm2', channel_id: B, content: 'old b' });
    input.value = 'editing b';
  }
}

function setupPatch(resultPromise) {
  globalThis.PlexiAPI = { editMessage: () => resultPromise };
}

test('a successful PATCH that lands after a channel switch updates A and leaves B alone', async () => {
  resetApp();
  const gate = deferred();
  setupPatch(gate.promise);
  startEditInA();

  const pending = MessageState.editMessage('m1', 'my edit');
  switchToB();
  const input = composer();

  // The PATCH body omits channel_id: the continuation must file the result
  // under the channel the edit was issued in, not the current one.
  gate.resolve({ id: 'm1', content: 'my edit', edited_at: 111 });
  await pending;

  assert.equal(input.value, 'draft in b', "the new channel's draft is not cleared");
  assert.equal(input.dataset.editId, undefined, 'no edit marker is invented in B');
  assert.equal(AppState.editingMessage, null, "B's edit state is not touched");
  assert.equal(AppState.messages[A][0].content, 'my edit', "A's message state is updated");
  assert.equal(String(AppState.messages[A][0].edited_at), '111',
    'the response is filed under A even without channel_id');
  assert.equal(toasts.some((t) => /Message edited/.test(t.message)), false,
    'a late success is not announced in B');
});

test('a late success does not tear down an edit started in the new channel', async () => {
  resetApp();
  const gate = deferred();
  setupPatch(gate.promise);
  startEditInA();

  const pending = MessageState.editMessage('m1', 'my edit');
  switchToB({ startEdit: true });
  const input = composer();

  gate.resolve({ id: 'm1', channel_id: A, content: 'my edit', edited_at: 111 });
  await pending;

  assert.equal(input.value, 'editing b', "B's edit draft survives");
  assert.equal(input.dataset.editId, 'm2', "B's edit target survives");
  assert.equal(AppState.editingMessage?.id, 'm2', "B's edit state survives");
  assert.match(win.document.querySelector('.edit-indicator')?.textContent ?? '', /Editing message/,
    "B's edit indicator is not replaced or removed");
  assert.equal(win.document.getElementById('message-form').classList.contains('editing'), true,
    "B's composer keeps its editing state");
  assert.equal(AppState.messages[A][0].content, 'my edit', "A's message state is still updated");
});

test('a late 409 refreshes A and never hijacks or clears B\'s composer/edit state', async () => {
  resetApp();
  const gate = deferred();
  setupPatch(gate.promise);
  startEditInA();

  const pending = MessageState.editMessage('m1', 'my edit');
  switchToB({ startEdit: true });
  const input = composer();

  gate.resolve({
    error: {
      code: 'EDIT_CONFLICT',
      message: 'Message was modified by another request; refresh and retry',
      actual_edited_at: 222,
    },
  });
  await pending;

  const indicator = win.document.querySelector('.edit-indicator');
  assert.equal(input.value, 'editing b', "B's edit draft survives the conflict");
  assert.equal(input.dataset.editId, 'm2', "B's edit target survives the conflict");
  assert.equal(AppState.editingMessage?.id, 'm2', "B's edit state survives the conflict");
  assert.match(indicator?.textContent ?? '', /Editing message/,
    "B's indicator keeps its own content");
  assert.doesNotMatch(indicator?.textContent ?? '', /changed while you were editing/,
    'the stale conflict UI does not take over B');
  assert.equal(String(AppState.messages[A][0].edited_at), '222',
    "A's rendered message still gets the fresh CAS token");
  assert.equal(
    toasts.some((t) => t.type === 'error' && /changed while you were editing/i.test(t.message)),
    true,
    'the fallback toast still reports the conflict for A',
  );
});

test('a thrown PATCH error after a switch leaves B\'s draft and edit state alone', async () => {
  resetApp();
  const gate = deferred();
  setupPatch(gate.promise);
  startEditInA();

  const pending = MessageState.editMessage('m1', 'my edit');
  switchToB();
  const input = composer();

  gate.reject(new Error('socket hang up'));
  await pending;

  assert.equal(input.value, 'draft in b', "B's draft survives a failed PATCH from A");
  assert.equal(input.dataset.editId, undefined, 'B has no edit marker to lose');
  assert.equal(AppState.editingMessage, null, 'no edit state is created in B');
  assert.equal(toasts.some((t) => t.type === 'error' && /Failed to edit message/.test(t.message)), true,
    'the failure is still announced');
});

test('a success in the still-current channel still tears the edit down', async () => {
  resetApp();
  setupPatch(Promise.resolve({ id: 'm1', channel_id: A, content: 'my edit', edited_at: 111 }));
  startEditInA();

  const result = await MessageState.editMessage('m1', 'my edit');

  const input = composer();
  assert.equal(result?.id, 'm1', 'the accepted edit is returned to the composer');
  assert.equal(input.value, '', 'the saved edit buffer is cleared');
  assert.equal(input.dataset.editId, undefined, 'the edit marker is dropped');
  assert.equal(AppState.editingMessage, null, 'the edit state is torn down');
  assert.equal(win.document.querySelector('.edit-indicator'), null, 'the indicator is removed');
  assert.equal(win.document.getElementById('message-form').classList.contains('editing'), false,
    'the composer leaves its editing state');
  assert.equal(toasts.some((t) => /Message edited/.test(t.message)), true,
    'a normal save is still confirmed');
});
