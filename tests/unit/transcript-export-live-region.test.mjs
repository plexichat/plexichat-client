/**
 * A11y regression: the transcript export modal swapped #export-progress for
 * #export-success / #export-error by toggling `hidden` only. Screen-reader
 * users were never told whether an export succeeded, failed, or timed out.
 * The outcome copy now mirrors into a persistent, visually-hidden polite live
 * region. Assertions are scalar / boolean only (no happy-dom DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const REGION_ID = 'transcript-export-live-region';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;

win.AppState = { currentUser: { id: 'user-a' }, messages: { c1: [] } };
globalThis.AppState = win.AppState;
win.openModal = () => {};

let nextExport = { error: null, value: null };
win.PlexiAPI = {
    baseUrl: 'https://plexichat.example',
    requestTranscriptExport: async () => nextExport.value,
};
globalThis.PlexiAPI = win.PlexiAPI;

const { showTranscriptExportModal } = await import('../../src/js/ui/transcript.js');
const { announceTranscriptStatus } = await import('../../src/js/ui/transcript-live-status.js');

const MODAL = `
    <div id="export-transcript-modal" class="modal hidden">
        <div class="modal-body">
            <select id="export-format"><option value="html" selected>HTML</option></select>
            <input id="export-from-date" />
            <input id="export-to-date" />
            <div id="export-progress" class="hidden"><p>Generating export, please wait...</p></div>
            <div id="export-error" class="error-message hidden"></div>
            <div id="export-success" class="hidden">
                <p>Export ready!</p>
                <a id="export-download-link" download>Download</a>
                <p id="export-artifact-manifest" class="hidden"></p>
            </div>
        </div>
        <div id="export-modal-actions"><button id="export-submit-btn">Export</button></div>
    </div>
`;

function setup() {
    document.body.innerHTML = MODAL;
}

const settle = async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

async function submitExport() {
    showTranscriptExportModal('c1');
    document.getElementById('export-submit-btn').click();
    await settle();
}

function liveRegion() {
    return document.getElementById(REGION_ID);
}

test('a successful export outcome is mirrored into a persistent polite live region', async () => {
    setup();
    nextExport = {
        error: null,
        value: { status: 'ready', file_url: '/exports/1', message_count: 42 },
    };
    await submitExport();

    const region = liveRegion();
    assert.ok(region, 'live region exists');
    assert.equal(region.getAttribute('role'), 'status');
    assert.equal(region.getAttribute('aria-live'), 'polite');
    assert.equal(region.getAttribute('aria-atomic'), 'true');
    assert.equal(region.classList.contains('pcx-sr-only'), true, 'visually hidden, no restyle');
    assert.equal(region.textContent.indexOf('Export ready') !== -1, true, 'success copy is announced');
    assert.equal(region.textContent.indexOf('42') !== -1, true, 'message count is announced');

    // The visible download link stays the element the modal owns; the mirror
    // never hijacks or restyles it.
    const visible = document.getElementById('export-download-link');
    assert.equal(visible.textContent.indexOf('Download (42 messages)') !== -1, true);
});

test('a failed export outcome is mirrored into the same single region', async () => {
    setup();
    nextExport = { error: null, value: { error: { message: 'Export quota exceeded' } } };
    await submitExport();

    const region = liveRegion();
    assert.ok(region, 'live region reused for failure copy');
    assert.equal(region.textContent.indexOf('Export quota exceeded') !== -1, true, 'failure is announced');
    assert.equal(document.querySelectorAll(`#${REGION_ID}`).length, 1, 'a single persistent region');
});

test('identical copy is deduped and an account switch clears the region', () => {
    setup();
    const copy = 'Export ready! Download (7 messages)';
    assert.equal(announceTranscriptStatus(copy), true);
    const region = liveRegion();
    const first = region.textContent;

    announceTranscriptStatus(copy);
    assert.equal(region.textContent, first, 'repeat announcement does not change the region');

    announceTranscriptStatus('Export ready! Download (9 messages)');
    assert.equal(region.textContent.indexOf('9') !== -1, true, 'new copy is announced');

    win.syncTranscriptLiveOwner('user-b');
    assert.equal(liveRegion().textContent === '', true, 'previous account outcome cleared on switch');
});
