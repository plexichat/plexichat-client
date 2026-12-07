// Usability/a11y regression: the "Report Content" modal (shown from the message
// / user context menu) is a role="dialog" with aria-modal, but it opened with a
// bare `classList.remove('hidden')`. Focus therefore stayed on the trigger (or
// on <body>), so keyboard and screen-reader users had to tab through the whole
// page behind the overlay before they could reach the form. Focus must move
// into the dialog on open and return to the opener when it closes.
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
window.AppState = globalThis.AppState;
window.PlexiAPI = globalThis.PlexiAPI;

const { showEnhancedReportModal } = await import(
    '../../src/js/features/reports.js'
);

function freshTrigger() {
    document.getElementById('enhanced-report-modal')?.remove();
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = 'Report';
    document.body.appendChild(trigger);
    trigger.focus();
    return trigger;
}

test('Report Content modal moves focus into the dialog on open', () => {
    const trigger = freshTrigger();
    assert.equal(document.activeElement === trigger, true, 'precondition: opener focused');

    showEnhancedReportModal({ id: 'msg-1' });

    const modal = document.getElementById('enhanced-report-modal');
    assert.ok(modal, 'modal exists');
    assert.equal(modal.classList.contains('hidden'), false, 'modal is visible');
    const dialog = modal.querySelector('[role="dialog"]');
    assert.ok(dialog, 'modal exposes a dialog role');
    assert.equal(dialog.contains(document.activeElement), true,
        'focus must move inside the dialog when it opens');
});

test('Report Content modal restores focus to the opener on close', () => {
    const trigger = freshTrigger();
    showEnhancedReportModal({ id: 'msg-1' });

    const modal = document.getElementById('enhanced-report-modal');
    const closeButton = modal.querySelector('.modal-header [data-close]');
    assert.ok(closeButton, 'dialog exposes a close button');
    closeButton.click();

    assert.equal(modal.classList.contains('hidden'), true, 'close hides the modal');
    assert.equal(document.activeElement === trigger, true,
        'focus returns to the opener when the dialog closes');
});
