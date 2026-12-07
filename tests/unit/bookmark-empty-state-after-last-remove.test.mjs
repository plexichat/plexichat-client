// UX regression: the Bookmarks saved-items panel painted its "No bookmarks
// yet" empty state only on the initial list fetch. Removing the last bookmark
// through the dialog's own Remove button rebuilt the bounded list with zero
// rows and left a blank panel, with no visible explanation and no hint how to
// add another item. Scalar/attribute assertions only; no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
window.showToast = () => {};
window.scrollToMessage = () => {};

const { showBookmarksModal } = await import('../../src/js/features/bookmarks.js');

const BOOKMARK = {
    id: '9001',
    message_id: '4242',
    conversation_id: '555',
    label: 'last saved item',
    message_content: 'the bookmarked message',
    created_at: 1718452800000,
};

function setup() {
    document.getElementById('bookmarks-modal')?.remove();
    globalThis.AppState = { currentChannel: { id: 555 } };
    globalThis.PlexiAPI = {
        listBookmarks: async () => ({ bookmarks: [{ ...BOOKMARK }] }),
        removeBookmark: async () => ({}),
    };
}

const settle = () => new Promise((r) => setImmediate(r));

test('removing the last saved item restores the visible empty state', async () => {
    setup();
    await showBookmarksModal();
    assert.equal(document.querySelectorAll('#bookmarks-list .feature-list-item').length, 1,
        'one saved item is listed before removal');
    assert.equal(document.querySelector('#bookmarks-list .feature-empty'), null,
        'empty state is hidden while an item is listed');

    const btn = document.querySelector('.feature-item-remove');
    btn.focus();
    assert.equal(document.activeElement === btn, true, 'remove button holds focus');

    btn.click();
    await settle();
    await settle();

    const list = document.getElementById('bookmarks-list');
    assert.equal(list.querySelectorAll('.feature-list-item').length, 0,
        'no saved-item rows remain after the last removal');
    const empty = list.querySelector('.feature-empty');
    assert.ok(empty, 'the empty state is shown again after the last removal');
    assert.match(empty.textContent, /no bookmarks yet/i,
        'empty state explains that there are no saved items');
    assert.match(empty.textContent, /right-click a message/i,
        'empty state explains how to add the next item');
    assert.equal(document.activeElement === list, true,
        'focus stays on the list container instead of <body>');
});
