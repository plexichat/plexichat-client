// Feedback and in-flight guard for the remove action on a bookmark row that
// arrives live via MESSAGE_BOOKMARK_ADD while the Bookmarks dialog is open.
// That row has its own listener in websocket-dispatch.js (it is NOT the
// delegated handler in features/bookmarks.js). Before the fix a thrown DELETE
// produced no toast at all, and a rapid double click issued two writes.
// Assertions are scalar / attribute values only -- toast kind and text,
// disabled, aria-busy, request count -- with no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

globalThis.AppState = { currentUser: { id: 'user-1' }, currentChannel: { id: 'chan-1' } };
window.AppState = globalThis.AppState;
globalThis.updateUserPanel = () => {};
globalThis.formatUserStatus = (s) => s;

let toasts = [];
const showToast = (message, kind) => {
    toasts.push({ message: String(message), kind: String(kind) });
};
globalThis.showToast = showToast;
window.showToast = showToast;

globalThis.PlexiAPI = { removeBookmark: async () => ({}) };
window.PlexiAPI = globalThis.PlexiAPI;

// A pre-fix async event listener that throws surfaces as an unhandled
// rejection. Keep the runner from aborting on it; the toast assertions below
// are the intended failure signal.
const onUnhandled = () => {};
process.on('unhandledRejection', onUnhandled);
test.after(() => process.removeListener('unhandledRejection', onUnhandled));

const { handleGatewayDispatch } = await import('../../src/js/websocket-dispatch.js');

const settle = () => new Promise((resolve) => setImmediate(resolve));
const click = (btn) => btn.dispatchEvent(
    new window.Event('click', { bubbles: true, cancelable: true }),
);

function liveRemoveButton() {
    document.body.innerHTML = `
        <div id="bookmarks-modal">
            <div id="bookmarks-list">
                <div class="feature-empty">No bookmarks yet.</div>
            </div>
        </div>
    `;
    handleGatewayDispatch({}, 'MESSAGE_BOOKMARK_ADD', {
        bookmark_id: 'bm-1',
        message_id: 'msg-1',
        label: 'a live bookmark',
        message_content: 'the bookmarked message',
        created_at: 0,
    });
    const btn = document.querySelector('#bookmarks-list .feature-item-remove');
    assert.ok(btn, 'the live-appended row exposes a remove button');
    return btn;
}

function errorToasts() {
    return toasts.filter((t) => t.kind === 'error');
}

test('a thrown network error on a live bookmark remove shows an error toast', async () => {
    toasts = [];
    const btn = liveRemoveButton();
    const original = PlexiAPI.removeBookmark;
    PlexiAPI.removeBookmark = async () => { throw new Error('network down'); };
    try {
        click(btn);
        await settle();
        await settle();
        const errors = errorToasts();
        assert.equal(errors.length, 1, 'a refused live remove must be reported');
        assert.match(errors[0].message, /failed to remove bookmark/i);
        assert.equal(errors[0].kind, 'error');
        assert.equal(btn.disabled, false, 'control re-enabled after the failure');
        assert.equal(btn.getAttribute('aria-busy'), null, 'busy state cleared after the failure');
    } finally {
        PlexiAPI.removeBookmark = original;
    }
});

test('a live bookmark remove is disabled and busy during the DELETE round trip', async () => {
    toasts = [];
    const btn = liveRemoveButton();
    const original = PlexiAPI.removeBookmark;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let calls = 0;
    PlexiAPI.removeBookmark = async () => { calls += 1; await gate; return {}; };
    try {
        click(btn);
        await settle();
        assert.equal(btn.disabled, true, 'control disabled while the DELETE is in flight');
        assert.equal(btn.getAttribute('aria-busy'), 'true', 'busy state exposed while removing');

        // Even if the UI fires a second click while the first is pending, the
        // handler must not schedule another write.
        click(btn);
        assert.equal(calls, 1, 'double submit did not fire a second DELETE');

        release({});
        await settle();
        await settle();
        assert.equal(calls, 1, 'only one write for the whole interaction');
        assert.equal(btn.disabled, false, 'control re-enabled after success');
        assert.equal(btn.getAttribute('aria-busy'), null, 'busy state cleared after success');
        assert.equal(errorToasts().length, 0, 'no error toast on success');
        assert.equal(toasts.filter((t) => t.kind === 'success').length, 1, 'success confirmed');
    } finally {
        PlexiAPI.removeBookmark = original;
    }
});
