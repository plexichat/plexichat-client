// Regression: deleting a message detached the focused row (or its Delete
// button) and dropped keyboard focus onto <body>. The removal callbacks in
// the messages.js bridge now move focus to the adjacent message row, or to
// the message list container when that was the last row. Scalar / attribute
// assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const AppState = {
  currentUser: { id: 'me' },
  currentChannel: { id: 'c1' },
  messages: { c1: [] },
};
globalThis.AppState = AppState;
win.AppState = AppState;

// The bridge IIFE bails out unless these are present. Stub state operations
// so the real bridge callbacks own the DOM removal under test.
win.MessageState = {
  deleteMessage: (id, handlers) => {
    handlers.onMessageDeleteRender({ id: String(id), channel_id: 'c1' });
  },
  handleMessageDelete: (data, handlers) => {
    handlers.onMessageDeleteRender({ ...data, channel_id: 'c1' });
  },
};
win.MessageUI = {};
win.MessageScroller = {};

await import('../../src/js/messages.js');

function render(...ids) {
  win.document.body.innerHTML = '<div id="messages-list"></div><input id="composer" />';
  const list = win.document.getElementById('messages-list');
  for (const id of ids) {
    const row = win.document.createElement('div');
    row.className = 'message';
    row.setAttribute('tabindex', '0');
    row.setAttribute('data-message-id', id);
    row.innerHTML = '<button type="button" class="delete-btn" aria-label="Delete message"></button>';
    list.appendChild(row);
  }
  return list;
}

const idOf = (el) => el?.getAttribute?.('data-message-id') ?? null;
const focusedDelete = () => win.document.activeElement?.getAttribute?.('aria-label') === 'Delete message';

test('deleting a focused message moves focus to the adjacent message row', () => {
  const list = render('m1', 'm2', 'm3');
  const rows = list.querySelectorAll('.message');
  rows[1].querySelector('.delete-btn').focus();
  assert.equal(focusedDelete(), true, 'Delete button focused before removal');

  win.deleteMessage('m2');

  assert.equal(list.querySelectorAll('.message').length, 2, 'the targeted row was removed');
  assert.equal(idOf(list.querySelectorAll('.message')[0]), 'm1', 'remaining rows are intact');
  assert.equal(idOf(win.document.activeElement), 'm1', 'focus moved to the row that slid into the removed slot');
});

test('deleting the last focused message moves focus to the message list container', () => {
  const list = render('only');
  list.querySelector('.delete-btn').focus();
  assert.equal(focusedDelete(), true, 'Delete button focused before removal');

  win.deleteMessage('only');

  assert.equal(list.querySelectorAll('.message').length, 0, 'the row was removed');
  assert.equal(win.document.activeElement === list, true, 'focus landed on the list, not <body>');
  assert.equal(list.getAttribute('tabindex'), '-1', 'the list is a programmatic focus stop');
});

test('a websocket MESSAGE_DELETE on the focused row keeps focus in the list', () => {
  const list = render('a', 'b');
  list.querySelector('[data-message-id="b"] .delete-btn').focus();
  assert.equal(focusedDelete(), true, 'Delete button focused before removal');

  win.handleMessageDelete({ id: 'b', channel_id: 'c1' });

  assert.equal(list.querySelectorAll('.message').length, 1, 'the targeted row was removed');
  assert.equal(idOf(win.document.activeElement), 'a', 'focus moved to the adjacent row instead of <body>');
});

test('removing a message while the composer is focused does not steal focus', () => {
  const list = render('a', 'b');
  const composer = win.document.getElementById('composer');
  composer.focus();
  assert.equal(win.document.activeElement === composer, true, 'composer focused before removal');

  win.deleteMessage('b');

  assert.equal(list.querySelectorAll('.message').length, 1, 'the row was removed');
  assert.equal(win.document.activeElement === composer, true, 'composer keeps focus');
});
