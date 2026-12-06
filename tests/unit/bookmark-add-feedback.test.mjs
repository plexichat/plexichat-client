// Feedback and in-flight guard for the bookmark "add" action. The context-menu
// Bookmark item calls addBookmarkFromMessage(), which used to await the POST
// with no catch and no re-entry guard: a thrown transport error announced
// nothing (and leaked an unhandled rejection), while two rapid activations
// issued two POSTs. Assertions are scalar / attribute values only -- toast
// kind/text, disabled, aria-busy, request count -- with no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
window.showToast = () => {};

const { addBookmarkFromMessage } = await import('../../src/js/features/bookmarks.js');

const MESSAGE = { id: 'msg-add-feedback-1' };
const settle = () => new Promise((resolve) => setImmediate(resolve));

function stubButton() {
    return {
        disabled: false,
        attrs: Object.create(null),
        setAttribute(name, value) { this.attrs[name] = String(value); },
        removeAttribute(name) { delete this.attrs[name]; },
        getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(this.attrs, name)
                ? this.attrs[name]
                : null;
        },
    };
}

function install(addBookmark, toasts) {
    globalThis.AppState = { currentChannel: { id: 'chan-add-feedback' } };
    globalThis.PlexiAPI = { addBookmark };
    globalThis.prompt = () => null;
    window.showToast = (message, kind) => {
        toasts.push({ message: String(message), kind: String(kind) });
    };
}

function errorToasts(toasts) {
    return toasts.filter((t) => t.kind === 'error');
}

test('a thrown network error on bookmark add announces an error and clears the busy state', async () => {
    const toasts = [];
    install(async () => { throw new Error('network down'); }, toasts);
    const btn = stubButton();

    const onUnhandled = () => {};
    process.on('unhandledRejection', onUnhandled);
    try {
        await addBookmarkFromMessage(MESSAGE, btn);
    } finally {
        process.removeListener('unhandledRejection', onUnhandled);
    }

    const errors = errorToasts(toasts);
    assert.equal(errors.length, 1, 'a refused add must be announced');
    assert.match(errors[0].message, /failed to bookmark/i);
    assert.match(errors[0].message, /network down/);
    assert.equal(errors[0].kind, 'error');
    assert.equal(btn.disabled, false, 'control re-enabled after the failure');
    assert.equal(btn.getAttribute('aria-busy'), null, 'busy state cleared after the failure');
});

test('a resolved { error } on bookmark add announces an error and clears the busy state', async () => {
    const toasts = [];
    install(async () => ({ error: { message: 'duplicate bookmark' } }), toasts);
    const btn = stubButton();

    await addBookmarkFromMessage(MESSAGE, btn);

    const errors = errorToasts(toasts);
    assert.equal(errors.length, 1, 'a resolved API error must be announced');
    assert.match(errors[0].message, /duplicate bookmark/);
    assert.equal(btn.disabled, false, 'control re-enabled after an API error');
    assert.equal(btn.getAttribute('aria-busy'), null, 'busy state cleared after an API error');
});

test('a second bookmark add while the first POST is in flight is ignored', async () => {
    const toasts = [];
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let calls = 0;
    install(async () => { calls += 1; await gate; return {}; }, toasts);
    const btn = stubButton();

    const first = addBookmarkFromMessage(MESSAGE, btn);
    await settle();
    assert.equal(calls, 1, 'the first activation issued the POST');
    assert.equal(btn.disabled, true, 'control disabled while the POST is in flight');
    assert.equal(btn.getAttribute('aria-busy'), 'true', 'busy state exposed while adding');

    const second = addBookmarkFromMessage(MESSAGE, btn);
    assert.equal(calls, 1, 'duplicate activation did not issue a second POST');
    assert.equal(btn.disabled, true, 'control stays busy while the first POST is in flight');
    assert.equal(btn.getAttribute('aria-busy'), 'true', 'busy state still exposed');

    release({});
    await Promise.all([first, second]);
    assert.equal(calls, 1, 'only one POST for the whole interaction');
    assert.equal(btn.disabled, false, 'control re-enabled after success');
    assert.equal(btn.getAttribute('aria-busy'), null, 'busy state cleared after success');
    assert.equal(toasts.filter((t) => t.kind === 'success').length, 1, 'success confirmed once');
});
