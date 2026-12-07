// Usability/a11y regression: the "Onboarding Presets" dialog is a role="dialog"
// with aria-modal, but it is shown by a bare `classList.remove('hidden')`. It is
// not in the shared openModal/closeModal stack, so the central Escape handler
// never sees it: keyboard users who open it can only dismiss it by hunting for
// the × button. Escape must close it through the same path the button/overlay
// use, restoring the opener's focus.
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
globalThis.PlexiAPI = {
    listOnboardingPresets: async () => ({ presets: [] }),
};
globalThis.showToast = () => {};
window.PlexiAPI = globalThis.PlexiAPI;
window.showToast = globalThis.showToast;

const { showOnboardingPresets } = await import(
    '../../src/js/features/onboarding.js'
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
    trigger.textContent = 'Presets';
    document.body.appendChild(trigger);
    trigger.focus();

    await showOnboardingPresets('server-1');

    const modal = document.getElementById('onboarding-presets-modal');
    assert.ok(modal, 'modal exists');
    assert.equal(modal.classList.contains('hidden'), false, 'modal is visible');
    assert.ok(modal.querySelector('[role="dialog"]'), 'modal exposes a dialog role');

    // Focus sits inside the dialog after it opens, as it would for a real user.
    modal.querySelector('[data-close]').focus();
    assert.equal(modal.contains(document.activeElement), true, 'focus is inside the dialog');
    return { trigger, modal };
}

test('Onboarding Presets modal closes on Escape and restores focus to the opener', async () => {
    document.getElementById('onboarding-presets-modal')?.remove();
    const { trigger, modal } = await openWithTrigger();

    keydown('Escape');

    assert.equal(modal.classList.contains('hidden'), true, 'Escape closes the dialog');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the opener');
});

test('Escape keeps working on a repeat open (listener bound once, not stacked)', async () => {
    const { trigger, modal } = await openWithTrigger();
    assert.equal(modal.classList.contains('hidden'), false, 'reopened dialog is visible');

    keydown('Escape');

    assert.equal(modal.classList.contains('hidden'), true, 'Escape closes the reopened dialog');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the new opener');
});
