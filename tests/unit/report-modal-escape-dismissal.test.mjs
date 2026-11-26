// Usability/a11y regression: the "Report Content" dialog is a role="dialog"
// with aria-modal and full focus handling, but it is shown by a bare
// `classList.remove('hidden')`. It is not in the shared openModal/closeModal
// stack, so the central Escape handler never sees it: keyboard users who open
// it can only dismiss it by hunting for the × / Cancel button. Escape must
// close it through the same path the buttons use, restoring the opener's focus.
//
// Assertions are deliberately scalar (focus identity / class flags) so the test
// never deep-diffs a happy-dom DOM object.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;
globalThis.Node = window.Node;
globalThis.Event = window.Event;
globalThis.AppState = { servers: [], channels: [], currentServer: {}, currentChannel: {} };
globalThis.PlexiAPI = {};
globalThis.showToast = () => {};
window.AppState = globalThis.AppState;
window.PlexiAPI = globalThis.PlexiAPI;
window.showToast = globalThis.showToast;

const { showEnhancedReportModal } = await import(
    '../../src/js/features/reports.js'
);

function keydown(key) {
    const target = document.activeElement || document.body;
    target.dispatchEvent(new window.KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
    }));
}

async function openWithTrigger() {
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = 'Report';
    document.body.appendChild(trigger);
    trigger.focus();
    await showEnhancedReportModal({ id: 'msg-1' });
    const modal = document.getElementById('enhanced-report-modal');
    const reason = modal.querySelector('#report-reason');
    reason.focus();
    assert.equal(modal.contains(document.activeElement), true, 'focus is inside the dialog');
    return { trigger, modal };
}

test('Report Content modal closes on Escape and restores focus to the opener', async () => {
    document.getElementById('enhanced-report-modal')?.remove();
    const { trigger, modal } = await openWithTrigger();

    keydown('Escape');

    assert.equal(modal.classList.contains('hidden'), true, 'Escape closes the dialog');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the opener');
});

test('Escape keeps working on a repeat open (listener bound once, not stacked)', async () => {
    // Reuse the cached modal element from the previous test: a repeat open must
    // still close on a single Escape, not require one press per accumulated
    // listener, and must restore the new opener's focus.
    const { trigger, modal } = await openWithTrigger();
    assert.equal(modal.classList.contains('hidden'), false, 'reopened dialog is visible');

    keydown('Escape');

    assert.equal(modal.classList.contains('hidden'), true, 'Escape closes the reopened dialog');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the new opener');
});
