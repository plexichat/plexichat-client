// Regression: startEditMessage in src/js/messages.js unconditionally replaced
// the composer contents with the newly clicked message. If the user had a
// dirty (modified but unsaved) edit in progress for another message, that
// draft was lost silently with no warning and no way to recover it.
// Starting an edit for another message must warn and keep the current draft
// until it is saved or cancelled; switching away from a pristine (untouched)
// edit remains allowed. Scalar assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const AppState = {
  currentUser: { id: 'me' },
  currentChannel: { id: 'c1', channel_type: 'text' },
  messages: {},
  pendingAttachments: [], replyingTo: null, editingMessage: null,
};
globalThis.AppState = AppState;
win.AppState = AppState;

let toasts = [];
win.showToast = (message, type) => { toasts.push({ message, type }); };
globalThis.showToast = win.showToast;

// The bridge IIFE bails out unless these are present.
win.MessageState = {};
win.MessageUI = {};
win.MessageScroller = {};
await import('../../src/js/messages.js');

function setMarkup() {
  toasts = [];
  AppState.editingMessage = null;
  win.document.body.innerHTML =
    '<div id="message-input-container">' +
      '<div class="message" data-message-id="m1" tabindex="0">row</div>' +
      '<form id="message-form"><textarea id="message-input"></textarea></form>' +
    '</div>';
}

test('starting an edit on another message preserves a dirty draft and warns', () => {
  setMarkup();
  const input = win.document.getElementById('message-input');

  win.startEditMessage({ id: 'm1', content: 'original one' });
  input.value = 'original one, revised';
  toasts = [];

  win.startEditMessage({ id: 'm2', content: 'original two' });

  assert.equal(AppState.editingMessage?.id, 'm1',
    'the in-progress edit target is not silently switched');
  assert.equal(input.value, 'original one, revised',
    'the dirty draft text is preserved verbatim');
  assert.equal(input.dataset.editId, 'm1',
    'the composer still targets the message being edited');
  assert.equal(toasts.some((t) => /unsaved/i.test(t.message)), true,
    'the user is warned about the unsaved edit instead of losing it silently');
  assert.equal(win.document.activeElement === input, true,
    'focus stays in the composer so the draft can be saved or cancelled');
});

test('starting an edit on another message still works from a pristine edit', () => {
  setMarkup();
  const input = win.document.getElementById('message-input');

  win.startEditMessage({ id: 'm1', content: 'original one' });
  assert.equal(input.value, 'original one');
  toasts = [];

  win.startEditMessage({ id: 'm2', content: 'original two' });

  assert.equal(AppState.editingMessage?.id, 'm2',
    'an untouched edit may be abandoned for the newly clicked message');
  assert.equal(input.value, 'original two');
  assert.equal(input.dataset.editId, 'm2');
  assert.equal(toasts.some((t) => /unsaved/i.test(t.message)), false,
    'no unsaved-change warning fires when nothing would be lost');
});

test('after cancelling a dirty edit, another message can be edited', () => {
  setMarkup();
  const input = win.document.getElementById('message-input');

  win.startEditMessage({ id: 'm1', content: 'original one' });
  input.value = 'dirty draft';
  win.startEditMessage({ id: 'm2', content: 'original two' });
  assert.equal(AppState.editingMessage?.id, 'm1', 'setup: switch was refused');

  win.cancelEdit();
  win.startEditMessage({ id: 'm2', content: 'original two' });

  assert.equal(AppState.editingMessage?.id, 'm2',
    'cancelling releases the draft so the next edit can start');
  assert.equal(input.value, 'original two');
  assert.equal(input.dataset.editId, 'm2');
});
