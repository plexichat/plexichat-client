// A11y/usability regression: opening Pinned Messages in a channel with no pins
// painted a bare sentence into a non-live region. Screen-reader users were never
// told the list was empty, and the copy never said how a message becomes
// pinned, so the empty modal was a dead end. The empty state is now a polite
// status region that names the state and the path that fills it.
//
// Assertions are scalar / attribute strings only -- no happy-dom DOM deep-diff
// (deep diffs OOM in this repo).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;
globalThis.AppState = { currentChannel: { id: 'chan-1' } };

await import('../../src/js/modules/messages/message-actions.js');
const MessageActions = window.MessageActions;

function pinnedList() {
    return document.getElementById('pinned-messages-list');
}

test('an empty pinned list is a polite status that explains how to pin', () => {
    document.body.innerHTML = '';
    MessageActions.showPinnedMessagesModal([]);

    const list = pinnedList();
    assert.ok(list, 'pinned list is mounted');
    const empty = list.querySelector('.empty-state');
    assert.ok(empty, 'empty state is rendered instead of a blank region');
    assert.equal(empty.getAttribute('role'), 'status', 'empty state is a status region');
    assert.equal(empty.getAttribute('aria-live'), 'polite', 'status is announced politely');
    assert.match(String(empty.textContent), /No pinned messages in this channel/);
    assert.match(
        String(empty.textContent),
        /Pin a message from its context menu/,
        'empty copy names the path that fills the list',
    );
    assert.equal(list.querySelectorAll('.pinned-message').length, 0, 'no phantom pins');
});

test('real pins replace the empty announcement', () => {
    document.body.innerHTML = '';
    MessageActions.showPinnedMessagesModal([]);
    assert.equal(pinnedList().querySelectorAll('[role="status"]').length, 1, 'empty status mounted');

    MessageActions.showPinnedMessagesModal([
        { id: 'p1', author_username: 'author', content: 'pinned body', created_at: 1 },
    ]);

    const list = pinnedList();
    assert.equal(list.querySelectorAll('[role="status"]').length, 0, 'no stale empty status');
    assert.equal(list.querySelectorAll('.pinned-message').length, 1, 'the real pin is mounted');
});
