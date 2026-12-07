// Regression: removing a bookmark re-renders the bounded list, which detaches
// the focused remove button. Focus then falls back to <body> and keyboard users
// lose their place in the modal. After a removal, focus must move to a sensible
// target -- the row that slid into the removed slot, the last remaining row, or
// the list container when nothing remains. Scalar/boolean assertions only -- no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
window.showToast = () => {};
window.scrollToMessage = () => {};

const { showBookmarksModal } = await import('../../src/js/features/bookmarks.js');

const BOOKMARKS = [
    { id: '1', message_id: '100', conversation_id: '555', label: 'first', message_content: 'first', created_at: 1718452800000 },
    { id: '2', message_id: '200', conversation_id: '555', label: 'second', message_content: 'second', created_at: 1718452800001 },
];

function setup(removeBookmark, bookmarks = BOOKMARKS) {
    document.getElementById('bookmarks-modal')?.remove();
    globalThis.AppState = { currentChannel: { id: 555 } };
    globalThis.PlexiAPI = {
        listBookmarks: async () => ({ bookmarks: bookmarks.map((b) => ({ ...b })) }),
        removeBookmark,
    };
}

const settle = () => new Promise((r) => setImmediate(r));

function buttons() {
    return document.querySelectorAll('.feature-item-remove');
}

test('removing the focused bookmark moves focus to the remaining row, not <body>', async () => {
    setup(async () => ({}));
    await showBookmarksModal();
    assert.equal(buttons().length, 2, 'two remove buttons render');

    const first = buttons()[0];
    first.focus();
    assert.equal(document.activeElement === first, true, 'first remove button focused before removal');

    first.click();
    await settle();

    assert.equal(buttons().length, 1, 'one bookmark remains after removal');
    const remaining = buttons()[0];
    assert.equal(document.activeElement === remaining, true,
        'focus moved to the remaining remove button instead of <body>');
});

test('removing the last focused bookmark moves focus to the list container, not <body>', async () => {
    setup(async () => ({}), [BOOKMARKS[0]]);
    await showBookmarksModal();
    assert.equal(buttons().length, 1, 'one remove button renders');

    const only = buttons()[0];
    only.focus();
    assert.equal(document.activeElement === only, true, 'remove button focused before removal');

    only.click();
    await settle();

    const list = document.getElementById('bookmarks-list');
    assert.equal(buttons().length, 0, 'no bookmark rows remain');
    assert.equal(document.activeElement === list, true,
        'focus moved to the list container instead of <body>');
});
