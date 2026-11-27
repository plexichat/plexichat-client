// Regression: the "New Thread" dialog reported an empty thread name only as a
// toast ("Name required"): the offending input was never flagged, the message
// was not linked to it, and focus stayed on the Create button (WCAG 3.3.1 /
// 3.3.2 / 4.1.3). The visible message must now be tied to the control via the
// shared form-field-errors helper, focused, and cleared on correction, with
// the toast kept for parity.
//
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff (see
// scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Event = win.Event;

const state = { toasts: [] };
globalThis.AppState = { currentChannel: { id: 'chan-1' } };
globalThis.PlexiAPI = { createThread: async () => ({ id: 'thread-1' }) };
globalThis.showToast = (message, type) => { state.toasts.push({ message, type }); };
win.AppState = globalThis.AppState;
win.PlexiAPI = globalThis.PlexiAPI;
win.showToast = globalThis.showToast;

const { showCreateThreadModal } = await import(
    '../../src/js/features/thread.js'
);

async function openForm() {
    document.getElementById('create-thread-modal')?.remove();
    await showCreateThreadModal();
    return {
        input: document.getElementById('thread-name-input'),
        error: document.getElementById('thread-name-error'),
        btn: document.getElementById('thread-create-confirm'),
    };
}

const flush = () => new Promise((resolve) => { globalThis.setImmediate(resolve); });

test('empty thread name: linked, announced and focused instead of toast-only', async () => {
    state.toasts.length = 0;
    const { input, error, btn } = await openForm();
    btn.click();
    await flush();
    assert.equal(error.getAttribute('role'), 'alert', 'error is an announced alert');
    assert.equal(error.getAttribute('aria-live'), 'assertive', 'error is assertive');
    assert.match(error.textContent, /name required/i, 'message says what to fix');
    assert.equal(input.getAttribute('aria-invalid'), 'true', 'offending field flagged invalid');
    const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    assert.equal(ids.includes(error.id), true, 'aria-describedby links the error');
    assert.equal(document.activeElement === input, true, 'focus moves to the failing control');
    assert.equal(state.toasts.some((t) => /name required/i.test(t.message) && t.type === 'error'), true, 'toast parity kept');
});

test('correcting the name clears the flag, link and inline message', async () => {
    const { input, error, btn } = await openForm();
    btn.click();
    await flush();
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    input.value = 'release planning';
    input.dispatchEvent(new win.Event('input', { bubbles: true }));
    await flush();
    assert.equal(error.textContent, '', 'inline error cleared on correction');
    assert.equal(input.hasAttribute('aria-invalid'), false, 'aria-invalid removed');
    const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    assert.equal(ids.includes(error.id), false, 'aria-describedby link removed');
});

test('reopening the dialog clears a stale error state', async () => {
    const first = await openForm();
    first.btn.click();
    await flush();
    assert.equal(first.input.getAttribute('aria-invalid'), 'true');
    await showCreateThreadModal();
    const input = document.getElementById('thread-name-input');
    const error = document.getElementById('thread-name-error');
    assert.equal(input.hasAttribute('aria-invalid'), false, 'stale aria-invalid cleared on reopen');
    assert.equal(error.textContent, '', 'stale message cleared on reopen');
});
