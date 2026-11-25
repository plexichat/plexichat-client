// Usability/a11y regression: the "New Thread" dialog is a self-managed
// role="dialog" (aria-modal, its own Escape/focus handling) with a visible
// <h2> title. Without an accessible name a screen reader announces it as just
// "dialog", so the user cannot tell what it is for. The dialog must expose a
// resolvable accessible name: aria-labelledby pointing at a real, visible title
// element (or a non-empty aria-label), consistent with the other feature
// dialogs (forward, profile).
//
// Assertions are deliberately scalar/boolean (a single resolved name string)
// so the test never deep-diffs a happy-dom DOM object.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;
globalThis.Node = window.Node;
globalThis.Event = window.Event;

globalThis.AppState = { currentChannel: { id: 'chan-1' } };
globalThis.PlexiAPI = {
    createThread: async () => ({ id: 'thread-1' }),
};
globalThis.showToast = () => {};
window.AppState = globalThis.AppState;
window.PlexiAPI = globalThis.PlexiAPI;
window.showToast = globalThis.showToast;

const { showCreateThreadModal } = await import(
    '../../src/js/features/thread.js'
);

/**
 * Resolve the accessible name the way an assistive tech would: aria-labelledby
 * to a real, visible element wins; otherwise a non-empty aria-label. A dangling
 * id reference resolves to no name.
 * @returns {string} the resolved name (empty string means unnamed)
 */
function resolveAccessibleName(dialog) {
    const labelledBy = dialog.getAttribute('aria-labelledby');
    if (labelledBy) {
        const parts = labelledBy
            .trim()
            .split(/\s+/)
            .map((id) => dialog.ownerDocument.getElementById(id))
            .filter((el) => el
                && el.getAttribute('aria-hidden') !== 'true'
                && !el.closest('[hidden]')
                && !el.closest('[aria-hidden="true"]'))
            .map((el) => (el.textContent || '').trim())
            .filter(Boolean);
        return parts.join(' ');
    }
    const label = dialog.getAttribute('aria-label');
    return label ? label.trim() : '';
}

test('New Thread dialog opens with a resolvable accessible name', async () => {
    document.getElementById('create-thread-modal')?.remove();
    await showCreateThreadModal();

    const dialog = document.querySelector('#create-thread-modal [role="dialog"]');
    assert.ok(dialog, 'dialog exists');

    const name = resolveAccessibleName(dialog);
    assert.equal(Boolean(name), true,
        `dialog must expose an accessible name, resolved ${JSON.stringify(name)}`);
});
