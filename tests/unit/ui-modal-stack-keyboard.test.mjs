// Usability regression: dynamically created modals used to toggle `.hidden`
// directly instead of going through openModal/closeModal. They therefore never
// entered the modal stack, so focus stayed behind the overlay, Tab walked into
// the page underneath, and (for the dismissible ones) Escape did nothing.
// Route them through the shared stack: focus moves in on open, Tab cycles
// inside, persistent dialogs still refuse Escape, and closing restores focus.
//
// Assertions are scalar / boolean only -- never deep-diff a happy-dom tree.

import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;

globalThis.AppState = { currentServer: { id: 'server-1' } };
globalThis.PlexiAPI = {
    updateMe: async () => ({}),
    logout: async () => {},
    getServerAutomodViolation: async () => ({ data: { id: 'v-1', created_at: 1700000000 } }),
};
globalThis.formatTimestamp = () => 'just now';

const {
    setupModalCloseHandlers,
    closeModal,
    showForceUsernameChangeModal,
    showAccountSuspendedModal,
    showAutoModAuditModal,
} = await import('../../src/js/ui/modal.js');
const { showHttpWarningModal } = await import('../../src/js/app/connection.js');

setupModalCloseHandlers();

const MODAL_IDS = [
    'force-username-change-modal',
    'account-suspended-modal',
    'automod-audit-modal',
    'http-warning-modal',
];

function opener() {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Open dialog';
    document.body.appendChild(button);
    button.focus();
    return button;
}

function keydown(key, options = {}) {
    const event = new window.KeyboardEvent('keydown', {
        key, bubbles: true, cancelable: true, ...options,
    });
    (document.activeElement || document.body).dispatchEvent(event);
    return event;
}

afterEach(() => {
    MODAL_IDS.forEach((id) => {
        if (document.getElementById(id)) closeModal(id);
    });
    document.querySelectorAll('button[type="button"]').forEach((button) => button.remove());
});

test('forced username dialog focuses its input, cycles Tab and refuses Escape', () => {
    opener();
    showForceUsernameChangeModal();

    const modal = document.getElementById('force-username-change-modal');
    assert.ok(modal, 'dialog exists');
    assert.equal(modal.classList.contains('hidden'), false, 'dialog is visible');
    assert.equal(modal.getAttribute('data-persistent'), 'true', 'hard-stop dialog stays persistent');

    const input = modal.querySelector('#new-forced-username');
    const submit = modal.querySelector('#btn-submit-forced-username');
    const logout = modal.querySelector('#btn-logout-forced-username');
    assert.ok(input && submit && logout, 'dialog exposes its controls');
    assert.equal(document.activeElement === input, true, 'focus moves into the dialog on open');

    logout.focus();
    const wrapped = keydown('Tab');
    assert.equal(wrapped.defaultPrevented, true, 'Tab is trapped inside the dialog');
    assert.equal(document.activeElement === input, true, 'Tab wraps from the last to the first control');

    const back = keydown('Tab', { shiftKey: true });
    assert.equal(back.defaultPrevented, true, 'Shift+Tab is trapped too');
    assert.equal(document.activeElement === logout, true, 'Shift+Tab wraps back to the last control');

    keydown('Escape');
    assert.equal(modal.classList.contains('hidden'), false, 'Escape cannot dismiss a persistent dialog');
});

test('suspended-account dialog focuses its only action and traps Tab', () => {
    opener();
    showAccountSuspendedModal('policy');

    const modal = document.getElementById('account-suspended-modal');
    assert.ok(modal, 'dialog exists');
    assert.equal(modal.classList.contains('hidden'), false, 'dialog is visible');
    const logout = modal.querySelector('#btn-logout-suspended');
    assert.ok(logout, 'dialog exposes the logout action');
    assert.equal(document.activeElement === logout, true, 'focus moves into the dialog on open');

    const trapped = keydown('Tab');
    assert.equal(trapped.defaultPrevented, true, 'Tab cannot leave the dialog');
    assert.equal(document.activeElement === logout, true, 'focus stays on the only control');

    keydown('Escape');
    assert.equal(modal.classList.contains('hidden'), false, 'Escape cannot dismiss a persistent dialog');
});

test('AutoMod audit dialog traps Tab, closes on Escape and restores focus', async () => {
    const trigger = opener();
    await showAutoModAuditModal('v-1');

    const modal = document.getElementById('automod-audit-modal');
    assert.ok(modal, 'dialog exists');
    assert.equal(modal.classList.contains('hidden'), false, 'dialog is visible');
    assert.equal(modal.contains(document.activeElement), true, 'focus moves into the dialog on open');

    const closeButtons = Array.from(modal.querySelectorAll('[data-close]'));
    assert.equal(closeButtons.length, 2, 'dialog exposes header and footer close controls');
    closeButtons[closeButtons.length - 1].focus();
    const wrapped = keydown('Tab');
    assert.equal(wrapped.defaultPrevented, true, 'Tab is trapped inside the dialog');
    assert.equal(document.activeElement === closeButtons[0], true, 'Tab wraps to the first control');

    keydown('Escape');
    assert.equal(modal.classList.contains('hidden'), true, 'Escape dismisses the dialog');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the opener');
});

test('HTTP warning dialog traps Tab and restores focus when acknowledged', () => {
    const trigger = opener();
    showHttpWarningModal();

    const modal = document.getElementById('http-warning-modal');
    assert.ok(modal, 'dialog exists');
    assert.equal(modal.getAttribute('data-persistent'), 'true', 'warning needs an explicit acknowledgement');
    const continueButton = modal.querySelector('#http-warning-continue');
    assert.ok(continueButton, 'dialog exposes its continue action');
    assert.equal(document.activeElement === continueButton, true, 'focus moves into the dialog on open');

    const trapped = keydown('Tab');
    assert.equal(trapped.defaultPrevented, true, 'Tab cannot leave the warning');
    assert.equal(document.activeElement === continueButton, true, 'focus stays on the only control');

    continueButton.click();
    assert.equal(modal.classList.contains('hidden'), true, 'acknowledging hides the warning');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the opener');
});
