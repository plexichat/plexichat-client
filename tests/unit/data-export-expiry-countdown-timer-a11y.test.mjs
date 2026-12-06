/**
 * A11y regression: the DSAR export "Expires: <date> · X min left" notice
 * repaints a shorter time-left on every refresh inside the polite
 * #data-export-list live region, so assistive tech re-announced the whole
 * changing due-time on each poll and drowned out the real status messages.
 * The painted notice is now an ARIA `timer` whose live value is opt-in
 * (role="timer" aria-live="off"): the ticks stay out of announcements while
 * the surrounding list and the dedicated export outcome region still
 * announce meaningful transitions. Scalar/attribute assertions only —
 * no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const SRC = readFileSync(new URL('../../src/js/settings/account/data-export.js', import.meta.url), 'utf8');
const HTML = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

/** The guarded expiry branch of renderExportItem (the paint path). */
function expiryBlock() {
    const start = SRC.indexOf("if (req.expires_at && ['ready', 'downloaded'].includes(statusKey)) {");
    assert.notEqual(start, -1, 'the expiry paint branch exists');
    const end = SRC.indexOf('\n        }', start);
    assert.notEqual(end, -1, 'the expiry paint branch is closed');
    return SRC.slice(start, end);
}

test('the paint path still renders a changing time-left countdown', () => {
    const block = expiryBlock();
    assert.match(block, /dataExportTimeLeft\(req\.expires_at\)/, 'countdown is still painted');
    assert.match(SRC, /function dataExportTimeLeft\(/, 'formatter is still present');
});

test('the ticking expiry notice is an opt-in ARIA timer, not a live region', () => {
    const block = expiryBlock();
    assert.match(block, /setAttribute\('role', 'timer'\)/, 'due-time exposes the ARIA timer role');
    assert.match(block, /setAttribute\('aria-live', 'off'\)/, 'per-refresh ticks are not auto-announced');
});

test('the surrounding list stays polite for meaningful status transitions', () => {
    assert.match(
        HTML,
        /id="data-export-list"[\s\S]{0,140}aria-live="polite"/,
        'status/help transitions in the list remain announced',
    );
    assert.match(SRC, /announceDataExportStatus\(/, 'the dedicated outcome region is still used');
});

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
// test worker open while leaving the module's timer bookkeeping intact.
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = () => 0;

const nowSec = () => Math.floor(Date.now() / 1000);
win.PlexiAPI = {
    baseUrl: 'https://plexichat.example',
    getDataExports: async () => ({
        requests: [{
            id: 7,
            format: 'json',
            status: 'ready',
            requested_at: nowSec() - 3600,
            expires_at: nowSec() + 1800,
            file_size_bytes: 1024,
        }],
    }),
    requestDataExport: async () => ({}),
};
globalThis.PlexiAPI = win.PlexiAPI;

const { setupDataExport, dataExportTimeLeft } = await import(
    '../../src/js/settings/account/data-export.js'
);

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

test('the painted expiry notice carries timer semantics without losing its copy', async () => {
    document.body.innerHTML = MODAL;
    await setupDataExport();

    const expiry = document.querySelector('.data-export-expiry');
    assert.ok(expiry, 'the expiry notice is painted');
    assert.equal(expiry.tagName, 'SMALL', 'still the same small print element');
    assert.equal(expiry.getAttribute('role'), 'timer');
    assert.equal(expiry.getAttribute('aria-live'), 'off');
    assert.equal(expiry.textContent.startsWith('Expires:'), true, 'absolute expiry date kept');
    assert.equal(expiry.textContent.includes('left'), true, 'relative time-left kept');
});

test('the time-left formatter still changes as the deadline approaches', () => {
    const fixedNow = Date.now();
    const realNow = Date.now;
    Date.now = () => fixedNow;
    try {
        const base = Math.ceil(fixedNow / 1000);
        assert.equal(dataExportTimeLeft(base + 30 * 60), '30 min left');
        assert.equal(dataExportTimeLeft(base + 90 * 60), '1 hr 30 min left');
        assert.equal(dataExportTimeLeft(base - 10), 'expired');
    } finally {
        Date.now = realNow;
    }
});

test.after(() => {
    globalThis.setInterval = realSetInterval;
});
