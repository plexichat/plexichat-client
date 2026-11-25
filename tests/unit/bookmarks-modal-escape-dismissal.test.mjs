// Usability/a11y regression: the Bookmarks dialog is a role="dialog" with
// aria-modal and its own show/hide, so the central Escape handler never sees
// it. Keyboard users could only dismiss it by hunting for the × / overlay.
// Escape must close it through the same close path as those controls,
// restoring the opener's focus, and the listener must be bound only once.
//
// Assertions are deliberately scalar (focus identity / class flags) so the
// test never deep-diffs a happy-dom DOM object.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;
globalThis.Node = window.Node;
globalThis.Event = window.Event;

globalThis.AppState = { servers: [], channels: {}, currentServer: {}, currentChannel: { id: '555' } };
globalThis.PlexiAPI = {
    listBookmarks: async () => ([{
        id: '1', message_id: '100', conversation_id: '555',
        label: 'first', message_content: 'first', created_at: 1718452800000,
    }]),
};
window.showToast = () => {};
window.scrollToMessage = () => {};
window.AppState = globalThis.AppState;
window.PlexiAPI = globalThis.PlexiAPI;
window.showToast = window.showToast;

const { showBookmarksModal } = await import(
    '../../src/js/features/bookmarks.js'
);

function keydown(key) {
    const target = document.activeElement || document.body;
    target.dispatchEvent(new window.KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
    }));
}

function opener() {
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = 'Bookmarks';
    document.body.appendChild(trigger);
    trigger.focus();
    return trigger;
}

test('Bookmarks modal closes on Escape and restores focus to the opener', async () => {
    document.getElementById('bookmarks-modal')?.remove();
    const trigger = opener();

    await showBookmarksModal();

    const modal = document.getElementById('bookmarks-modal');
    assert.ok(modal, 'modal exists');
    assert.equal(modal.classList.contains('hidden'), false, 'modal is visible');
    const dialog = modal.querySelector('[role="dialog"]');
    assert.ok(dialog, 'modal exposes a dialog role');

    const closeBtn = modal.querySelector('[data-close]');
    assert.ok(closeBtn, 'modal exposes a close control');
    closeBtn.focus();

    keydown('Escape');

    assert.equal(modal.classList.contains('hidden'), true, 'Escape closes the dialog');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the opener');
});

test('Escape dismissal stays single-wired and shares the close-button focus restore', async () => {
    document.getElementById('bookmarks-modal')?.remove();
    const trigger = opener();

    await showBookmarksModal();
    const modal = document.getElementById('bookmarks-modal');
    const closeBtn = modal.querySelector('[data-close]');
    closeBtn.focus();
    closeBtn.click();

    assert.equal(modal.classList.contains('hidden'), true, '× closes the dialog');
    assert.equal(document.activeElement === trigger, true, '× restores the opener focus');

    // Reopen the same cached modal: a stacked listener would fire twice and
    // the second close would target a stale opener.
    trigger.focus();
    await showBookmarksModal();
    assert.equal(document.getElementById('bookmarks-modal') === modal, true, 'modal element reused');
    assert.equal(modal.classList.contains('hidden'), false, 'modal reopens');

    keydown('Escape');

    assert.equal(modal.classList.contains('hidden'), true, 'Escape still closes on a repeat open');
    assert.equal(document.activeElement === trigger, true, 'focus restored on the repeat open');
});

test('Local Escape listener defers to the central handler once it is bound', async () => {
    // The normal app path binds setupModalCloseHandlers(); the dialog's own
    // Escape listener must stand down so the central, stack-aware handler owns
    // Escape. Scalar source assertion only -- no happy-dom DOM deep-diff.
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../../src/js/features/bookmarks.js', import.meta.url), 'utf8');
    assert.match(src, /dataset\.modalCloseHandlersBound === 'true'/, 'guards the local Escape listener');
    assert.match(src, /closeModal\(['"]bookmarks-modal['"]\)/, 'dismisses through closeModal');
});
