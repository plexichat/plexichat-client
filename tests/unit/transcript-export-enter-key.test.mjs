/**
 * A11y regression: the transcript export modal's "Export" action was a
 * `type="button"` wired with a click listener only. The modal holds a format
 * <select> and two date inputs but no <form>, so pressing Enter on a focused
 * control did nothing --- a keyboard user could not complete the primary
 * action without a mouse.
 *
 * Scalar/boolean assertions only: no happy-dom DOM deep-diff (see
 * scripts/run-node-test.mjs for why that is dangerous here).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;

win.AppState = { currentUser: { id: 'user-a' }, messages: { c1: [] } };
globalThis.AppState = win.AppState;
win.openModal = () => {};

let exportCalls = 0;
win.PlexiAPI = {
    baseUrl: 'https://plexichat.example',
    requestTranscriptExport: async () => {
        exportCalls += 1;
        return { status: 'ready', file_url: '/exports/1', message_count: 3 };
    },
};
globalThis.PlexiAPI = win.PlexiAPI;

const { showTranscriptExportModal } = await import('../../src/js/ui/transcript.js');

// Mirrors the real dialog in app.html: controls + a type=button action, no form.
const MODAL = `
    <div id="export-transcript-modal" class="modal hidden">
        <div class="modal-body">
            <select id="export-format"><option value="html" selected>HTML</option></select>
            <input type="date" id="export-from-date" />
            <input type="date" id="export-to-date" />
            <div id="export-progress" class="hidden"></div>
            <div id="export-error" class="error-message hidden"></div>
            <div id="export-success" class="hidden">
                <a id="export-download-link" download>Download</a>
                <p id="export-artifact-manifest" class="hidden"></p>
            </div>
        </div>
        <div id="export-modal-actions">
            <button type="button" id="export-submit-btn">Export</button>
        </div>
    </div>`;

function setup() {
    exportCalls = 0;
    document.body.innerHTML = MODAL;
}

const settle = async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

function pressEnter(el) {
    el.dispatchEvent(new win.KeyboardEvent('keydown', {
        key: 'Enter', bubbles: true, cancelable: true,
    }));
}

test('Enter on a focused export control triggers the primary action', async () => {
    setup();
    showTranscriptExportModal('c1');

    const date = document.getElementById('export-from-date');
    date.focus();
    assert.equal(document.activeElement === date, true, 'date input can hold focus');

    pressEnter(date);
    await settle();
    assert.equal(exportCalls, 1, 'Enter on the date input must submit the export');
});

test('reopening the modal does not stack Enter handlers', async () => {
    setup();
    showTranscriptExportModal('c1');
    showTranscriptExportModal('c1');

    const select = document.getElementById('export-format');
    pressEnter(select);
    await settle();
    assert.equal(exportCalls, 1, 'two opens must still yield a single export request');
});
