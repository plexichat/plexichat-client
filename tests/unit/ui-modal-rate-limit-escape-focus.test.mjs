// Regression: showRateLimitModal built and showed its dialog with a private
// `close()` that only added `.hidden`, bypassing the central openModal/
// closeModal stack. That dialog was therefore invisible to the Escape handler
// (which only looks at the tracked top modal) and never captured/restored the
// opener's focus. Route it through the shared modal machinery instead.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;

const { setupModalCloseHandlers, showRateLimitModal } = await import(
    '../../src/js/ui/modal.js'
);

function keydown(key) {
    const target = document.activeElement || document.body;
    target.dispatchEvent(new window.KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
    }));
}

test('rate-limit modal closes on Escape and restores focus to its opener', () => {
    const trigger = document.createElement('button');
    trigger.type = 'button';
    document.body.appendChild(trigger);
    trigger.focus();

    setupModalCloseHandlers();
    showRateLimitModal({ endpoint: 'messages' });

    const modal = document.getElementById('rate-limit-modal');
    assert.ok(modal, 'modal exists');
    assert.equal(modal.classList.contains('hidden'), false, 'modal is visible');

    // Simulate the user reaching inside the dialog before dismissing it.
    const gotIt = modal.querySelector('.btn-primary');
    assert.ok(gotIt, 'dialog has a primary action');
    gotIt.focus();

    keydown('Escape');

    assert.equal(modal.classList.contains('hidden'), true, 'Escape closes the modal');
    assert.ok(document.activeElement === trigger, 'focus returns to the opener');
});
