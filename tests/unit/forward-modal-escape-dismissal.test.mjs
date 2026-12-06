// Usability/a11y regression: the "Forward Message" dialog is a role="dialog"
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

globalThis.AppState = { servers: [], channels: {}, currentServer: {}, currentChannel: {} };
globalThis.PlexiAPI = {
    getDMChannels: async () => [{ id: 'chan-1', name: 'alice' }],
    forwardMessage: async () => ({}),
};
globalThis.showToast = () => {};
window.AppState = globalThis.AppState;
window.PlexiAPI = globalThis.PlexiAPI;
window.showToast = globalThis.showToast;

const { showForwardModal } = await import(
    '../../src/js/features/forward.js'
);

function keydown(key) {
    const target = document.activeElement || document.body;
    target.dispatchEvent(new window.KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
    }));
}

const MESSAGE = { id: 'msg-1', author_username: 'alice', content: 'hello' };

test('Forward Message modal closes on Escape and restores focus to the opener', async () => {
    document.getElementById('forward-modal')?.remove();
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = 'Forward';
    document.body.appendChild(trigger);
    trigger.focus();

    await showForwardModal(MESSAGE);

    const modal = document.getElementById('forward-modal');
    assert.ok(modal, 'modal exists');
    assert.equal(modal.classList.contains('hidden'), false, 'modal is visible');
    const dialog = modal.querySelector('[role="dialog"]');
    assert.ok(dialog, 'modal exposes a dialog role');

    // Focus sits inside the dialog after it opens, as it would for a real user.
    const select = modal.querySelector('#forward-target');
    assert.ok(select, 'dialog exposes the target select');
    select.focus();

    keydown('Escape');

    assert.equal(modal.classList.contains('hidden'), true, 'Escape closes the dialog');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the opener');
});
