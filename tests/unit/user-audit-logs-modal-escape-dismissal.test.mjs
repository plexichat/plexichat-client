// Usability/a11y regression: the "Your Audit Logs" dialog is a role="dialog"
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
globalThis.AppState = { servers: [], channels: [], currentServer: {}, currentChannel: {} };
globalThis.PlexiAPI = {
    getUserAuditLogs: async () => ({ entries: [] }),
};
globalThis.showToast = () => {};
globalThis.BoundedList = { dispose() {}, render() {} };
window.AppState = globalThis.AppState;
window.PlexiAPI = globalThis.PlexiAPI;
window.showToast = globalThis.showToast;
window.BoundedList = globalThis.BoundedList;

const { showUserAuditLogsModal } = await import(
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
    trigger.textContent = 'Audit logs';
    document.body.appendChild(trigger);
    trigger.focus();
    await showUserAuditLogsModal(null);
    const modal = document.getElementById('user-audit-logs-modal');
    const filter = modal.querySelector('#audit-log-server-filter');
    filter.focus();
    assert.equal(modal.contains(document.activeElement), true, 'focus is inside the dialog');
    return { trigger, modal };
}

test('User Audit Logs modal closes on Escape and restores focus to the opener', async () => {
    document.getElementById('user-audit-logs-modal')?.remove();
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

test('Audit Logs dialog is stack-managed with a guarded local Escape listener', async () => {
    // Scalar source assertions only: the dialog must use the shared modal
    // stack and a guarded local Escape listener, with no direct hidden toggle.
    // No happy-dom DOM object is deep-diffed.
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../../src/js/features/reports.js', import.meta.url), 'utf8');
    assert.match(
        src,
        /import \{ openModal, closeModal \} from ['"]\.\.\/ui\/modal\.js['"]/,
        'imports the shared modal helpers',
    );
    const fn = src.slice(src.indexOf('export async function showUserAuditLogsModal'));
    assert.match(fn, /openModal\(['"]user-audit-logs-modal['"]\)/, 'opens via openModal');
    assert.match(fn, /closeModal\(['"]user-audit-logs-modal['"]\)/, 'closes via closeModal');
    assert.match(fn, /dataset\.modalCloseHandlersBound === 'true'/, 'guards the local Escape listener');
    assert.doesNotMatch(fn, /classList\.add\(['"]hidden['"]\)/, 'no direct hidden toggle');
});
