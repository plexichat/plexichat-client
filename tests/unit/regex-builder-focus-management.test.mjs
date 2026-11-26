// Regression: the "Regex Tester (re2)" settings dialog
// (src/js/modules/servers/parts/server-extras.js) was opened by toggling
// `.hidden` directly: focus stayed on the trigger behind the overlay, the
// dialog carried no role, and both dismissal paths (the x / Close button and
// the overlay) simply hid it without handing focus back. Keyboard users were
// stranded on <body> after closing. Assertions are scalar focus identities
// and attribute checks only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;
globalThis.showElementLoading = () => {};
globalThis.confirm = () => true;
window.confirm = globalThis.confirm;
window.showToast = () => {};
globalThis.showToast = window.showToast;

const state = { currentServer: { id: 'srv-1' }, currentUser: { id: 'acct-1' } };
globalThis.AppState = state;
window.AppState = state;
globalThis.PlexiAPI = {
    getApprovedBots: async () => [],
    getBotRequests: async () => [],
    getBotDirectory: async () => ({ bot_list: [] }),
    getServerStickers: async () => [],
};
window.PlexiAPI = globalThis.PlexiAPI;

const { openRegexBuilder } = await import('../../src/js/modules/servers/parts/server-extras.js');

function setup() {
    document.getElementById('regex-builder-modal')?.remove();
    document.body.innerHTML = '<button id="open-regex-builder-btn">Open regex tester</button>';
    const trigger = document.getElementById('open-regex-builder-btn');
    trigger.focus();
    return trigger;
}

test('opening the Regex Tester moves focus into the dialog and names it modal', () => {
    setup();
    openRegexBuilder();
    const modal = document.getElementById('regex-builder-modal');
    assert.equal(modal.classList.contains('hidden'), false, 'dialog is visible');
    assert.equal(modal.getAttribute('role'), 'dialog', 'dialog exposes a role');
    assert.equal(modal.getAttribute('aria-modal'), 'true', 'dialog is modal to assistive tech');
    const pattern = modal.querySelector('#test-regex-pattern');
    assert.equal(document.activeElement === pattern, true, 'focus lands on the first control');
});

test('the dismiss button restores focus to the opener', () => {
    const trigger = setup();
    openRegexBuilder();
    const modal = document.getElementById('regex-builder-modal');
    modal.querySelector('[data-close]').click();
    assert.equal(modal.classList.contains('hidden'), true, 'dialog hidden after dismissal');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the opener');
});

test('the overlay restores focus to the opener', () => {
    const trigger = setup();
    openRegexBuilder();
    const modal = document.getElementById('regex-builder-modal');
    modal.querySelector('.modal-overlay').click();
    assert.equal(modal.classList.contains('hidden'), true, 'dialog hidden after overlay dismissal');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the opener');
});

test('a detached opener is skipped rather than focusing a stale node', () => {
    const trigger = setup();
    openRegexBuilder();
    trigger.remove();
    const modal = document.getElementById('regex-builder-modal');
    modal.querySelector('[data-close]').click();
    assert.equal(modal.classList.contains('hidden'), true, 'dialog is hidden');
    assert.equal(document.activeElement === trigger, false, 'stale opener is not re-focused');
});
