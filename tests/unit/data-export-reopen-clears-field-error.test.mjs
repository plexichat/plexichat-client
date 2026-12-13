/**
 * UX regression: after a rejected DSAR export request (wrong password) the
 * settings "Request Data Export" dialog was reopened with the password field
 * still `aria-invalid="true"` and still described by the (now empty) error
 * node. #data-export-error was cleared with plain textContent, which leaves
 * the field-level state from flagFieldError() behind. The legacy settings
 * surface and the sibling delete-account dialog clear that state on open via
 * the shared clearFieldError() helper. Attribute assertions only; no
 * happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;

win.AppState = { currentUser: { id: 'user-a' } };
globalThis.AppState = win.AppState;
win.renderSpinner = () => '';
globalThis.renderMenuLoading = () => '';

// setupDataExport() installs a 15s poll interval; keep it from holding the
// node test worker open while leaving the module's timer bookkeeping intact.
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = () => 0;

win.PlexiAPI = {
    baseUrl: 'https://plexichat.example',
    getDataExports: async () => ({ requests: [] }),
    requestDataExport: async () => ({
        error: { code: 403, message: 'Incorrect password. Please try again.' },
    }),
};
globalThis.PlexiAPI = win.PlexiAPI;

const { setupDataExport } = await import('../../src/js/settings/account/data-export.js');

const MODAL = `
    <button id="request-data-export-btn"></button>
    <button id="refresh-data-export-btn"></button>
    <div id="data-export-rate-limit-info" class="data-export-hint"></div>
    <div id="data-export-modal" class="modal hidden">
        <div class="modal-overlay"></div>
        <div class="modal-content">
            <h2>Request Data Export</h2>
            <form id="data-export-form">
                <select id="data-export-format"><option value="json" selected>JSON</option></select>
                <input id="data-export-password" value="wrong" />
                <div class="error-message" id="data-export-error"></div>
                <button type="submit">Submit Request</button>
                <button type="button" data-close>Cancel</button>
            </form>
        </div>
    </div>
    <div id="data-export-list"></div>
`;

const settle = async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

test('reopening the export dialog clears the previous wrong-password state', async () => {
    document.body.innerHTML = MODAL;
    await setupDataExport();

    const form = document.getElementById('data-export-form');
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
    await settle();

    const password = document.getElementById('data-export-password');
    const error = document.getElementById('data-export-error');
    assert.equal(password.getAttribute('aria-invalid'), 'true', 'precondition: rejected attempt flags the field');
    assert.match(password.getAttribute('aria-describedby') || '', /data-export-error/,
        'precondition: rejected attempt links the error copy');
    assert.notEqual(error.textContent, '', 'precondition: rejected attempt shows copy');

    document.getElementById('request-data-export-btn').dispatchEvent(new win.Event('click'));
    await settle();

    assert.equal(password.hasAttribute('aria-invalid'), false,
        'reopened dialog no longer marks the password invalid');
    assert.equal((password.getAttribute('aria-describedby') || '').includes('data-export-error'), false,
        'reopened dialog drops the stale error link');
    assert.equal(error.textContent, '', 'reopened dialog shows no stale error copy');
});

test.after(() => {
    globalThis.setInterval = realSetInterval;
});
