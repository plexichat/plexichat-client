/**
 * A11y regression: the DSAR (data export) request form wrote failure copy into
 * #data-export-error purely by setting textContent (rate limited, wrong
 * password, network error). Screen-reader users were never told the async
 * request failed. The copy now mirrors into a persistent, visually-hidden
 * polite live region, following the connection-status / transcript-export
 * patterns. Assertions are scalar / boolean only (no DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const REGION_ID = 'data-export-live-region';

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
// node test worker open. A no-op keeps the module's timer bookkeeping intact.
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = () => 0;

let nextRequest = { error: null, value: null };
win.PlexiAPI = {
    baseUrl: 'https://plexichat.example',
    getDataExports: async () => ({ requests: [] }),
    requestDataExport: async () => nextRequest.value,
};
globalThis.PlexiAPI = win.PlexiAPI;

const { setupDataExport } = await import('../../src/js/settings/account/data-export.js');
const {
    announceDataExportStatus,
    syncDataExportLiveOwner,
} = await import('../../src/js/settings/account/data-export-live-status.js');

const MODAL = `
    <div id="request-data-export-btn"></div>
    <button id="refresh-data-export-btn"></button>
    <div id="data-export-rate-limit-info" class="data-export-hint"></div>
    <div id="data-export-modal" class="modal hidden">
        <form id="data-export-form">
            <select id="data-export-format"><option value="json" selected>JSON</option></select>
            <input id="data-export-password" value="hunter2" />
            <div class="error-message" id="data-export-error"></div>
            <button type="submit">Submit Request</button>
        </form>
    </div>
    <div id="data-export-list"></div>
`;

function setup() {
    document.body.innerHTML = MODAL;
}

const settle = async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

async function submitRequest() {
    await setupDataExport();
    const form = document.getElementById('data-export-form');
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
    await settle();
}

function liveRegion() {
    return document.getElementById(REGION_ID);
}

test('a failed export request is mirrored into a persistent polite live region', async () => {
    setup();
    nextRequest = { error: null, value: { error: { code: 403, message: 'Incorrect password. Please try again.' } } };
    await submitRequest();

    const region = liveRegion();
    assert.ok(region, 'live region exists');
    assert.equal(region.getAttribute('role'), 'status');
    assert.equal(region.getAttribute('aria-live'), 'polite');
    assert.equal(region.getAttribute('aria-atomic'), 'true');
    assert.equal(region.classList.contains('pcx-sr-only'), true, 'visually hidden, no restyle');
    assert.equal(region.textContent.indexOf('Incorrect password') !== -1, true, 'failure copy is announced');

    // The visible error element stays the one the form owns; the mirror never
    // hijacks or restyles it (no behaviour regression).
    const visible = document.getElementById('data-export-error');
    assert.equal(visible.textContent.indexOf('Incorrect password') !== -1, true);
    assert.equal(document.querySelectorAll(`#${REGION_ID}`).length, 1, 'a single persistent region');
});

test('a rate-limited request failure is announced too', async () => {
    setup();
    nextRequest = { error: null, value: { error: { code: 429, message: 'Server error' } } };
    await submitRequest();

    const region = liveRegion();
    assert.ok(region, 'live region reused for the rate-limit copy');
    assert.equal(region.textContent.indexOf('one export every 24 hours') !== -1, true,
        'the localizable rate-limit copy is announced');
});

test('identical copy is deduped and an account switch clears the region', () => {
    setup();
    syncDataExportLiveOwner('user-a');
    const copy = 'Failed to submit request';
    assert.equal(announceDataExportStatus(copy), true);
    const region = liveRegion();
    const first = region.textContent;

    announceDataExportStatus(copy);
    assert.equal(region.textContent, first, 'repeat announcement does not change the region');

    announceDataExportStatus('Incorrect password. Please try again.');
    assert.equal(region.textContent.indexOf('Incorrect password') !== -1, true, 'new copy is announced');

    win.syncDataExportLiveOwner('user-b');
    assert.equal(liveRegion().textContent === '', true, 'previous account outcome cleared on switch');
});

test.after(() => {
    globalThis.setInterval = realSetInterval;
});
