// A11y regression (WCAG 3.3.1 / 3.3.2 / 4.1.3): the "Report User" dialog
// reported an empty reason only through a toast. The offending control was
// never flagged aria-invalid, had no aria-describedby link to a visible
// message, and focus was never moved to it. Scalar attribute assertions only:
// no happy-dom DOM deep-diff (see scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.Event = win.Event;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Node = win.Node;
globalThis.AppState = { currentUser: { id: 'user-1' }, currentChannel: { id: 'chan-1' } };
win.AppState = globalThis.AppState;
const toasts = [];
globalThis.PlexiAPI = { reportUser: async () => ({ success: true }) };
win.PlexiAPI = globalThis.PlexiAPI;
globalThis.showToast = (message, type) => { toasts.push({ message, type }); };
win.showToast = globalThis.showToast;
globalThis.getAvatarColor = () => '#fff';
win.getAvatarColor = globalThis.getAvatarColor;
globalThis.renderSpinner = () => '';
win.renderSpinner = globalThis.renderSpinner;

const { showReportUserModal } = await import(
    '../../src/js/friends/context-menu.js?field-error-link'
);

function open() {
    document.getElementById('report-user-modal')?.remove();
    showReportUserModal('user-2', 'bob');
    toasts.length = 0;
    return document.getElementById('report-user-modal');
}
const flush = () => new Promise((resolve) => { globalThis.setImmediate(resolve); });

test('empty reason gets an announced, linked, focused inline error (toast copy kept)', async () => {
    open();
    const field = document.getElementById('report-user-reason');
    const error = document.getElementById('report-user-reason-error');
    assert.ok(error, 'inline error node exists');
    assert.equal(error.classList.contains('field-error'), true, 'error is visible');
    document.getElementById('submit-user-report-btn').click();
    await flush();
    assert.equal(error.getAttribute('role'), 'alert', 'error is announced');
    assert.match(error.textContent, /reason/i, 'message says what to fix');
    assert.equal(field.getAttribute('aria-invalid'), 'true', 'field flagged invalid');
    const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    assert.equal(ids.includes(error.id), true, 'aria-describedby links the error');
    assert.equal(document.activeElement === field, true, 'focus moves to the invalid field');
    assert.match(toasts.at(-1).message, /reason/i, 'toast copy is preserved');
});

test('correcting the reason clears the inline error, aria-invalid and aria-describedby', async () => {
    open();
    document.getElementById('submit-user-report-btn').click();
    await flush();
    const field = document.getElementById('report-user-reason');
    assert.equal(field.getAttribute('aria-invalid'), 'true', 'precondition: flagged');
    field.value = 'spamming my dm';
    field.dispatchEvent(new win.Event('input', { bubbles: true }));
    assert.equal(document.getElementById('report-user-reason-error').textContent, '', 'inline copy cleared');
    assert.equal(field.hasAttribute('aria-invalid'), false, 'aria-invalid removed');
    const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    assert.equal(ids.includes('report-user-reason-error'), false, 'link removed');
});
