// Regression: removing a bookmark is an async DELETE round-trip, but the
// delegated remove handler in showBookmarksModal had no in-flight guard and no
// loading state. A rapid double-click issued two DELETE requests (and gave no
// visual acknowledgement until the first settled). Assertions are scalar /
// boolean only -- a request counter and button state -- with no happy-dom DOM
// deep-diff.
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
    id: '7001',
    message_id: '4242',
    conversation_id: '555',
    label: 'a bookmark',
    message_content: 'the bookmarked message',
    created_at: 1718452800000,
};

function setup(removeBookmark) {
    // Fresh modal per test so the delegated handler closure (and any in-flight
    // guard it owns) starts clean.
    document.getElementById('bookmarks-modal')?.remove();
    globalThis.AppState = { currentChannel: { id: 555 } };
    globalThis.PlexiAPI = {
        listBookmarks: async () => ({ bookmarks: [{ ...BOOKMARK }] }),
        removeBookmark,
    };
}

async function openRemoveButton() {
    await showBookmarksModal();
    const btn = document.querySelector('.feature-item-remove');
    assert.ok(btn, 'a remove button renders for the bookmark');
    return btn;
}

const settle = () => new Promise((r) => setImmediate(r));

test('a second remove click while the first DELETE is in flight is ignored', async () => {
    let resolveGate;
    const gate = new Promise((r) => { resolveGate = r; });
    let calls = 0;
    setup(() => { calls += 1; return gate; });

    const btn = await openRemoveButton();
    btn.click();
    btn.click();
    assert.equal(calls, 1, 'only one DELETE is issued for two rapid clicks');

    resolveGate({});
    await gate;
    await settle();
    assert.equal(calls, 1, 'still one DELETE once the request settles');
});

test('the remove button exposes a busy state while the DELETE is in flight', async () => {
    let resolveGate;
    const gate = new Promise((r) => { resolveGate = r; });
    setup(() => gate);

    const btn = await openRemoveButton();
    btn.click();
    assert.equal(btn.disabled, true, 'button is disabled while removing');
    assert.equal(btn.getAttribute('aria-busy'), 'true', 'busy state is exposed while removing');

    resolveGate({});
    await gate;
    await settle();
    assert.equal(btn.disabled, false, 'button is re-enabled once the request settles');
    assert.equal(btn.getAttribute('aria-busy'), null, 'busy state is cleared after settling');
});
