// Usability/a11y regression: the "Forward Message" dialog is a role="dialog"
// with aria-modal, full focus handling and a visible <h2> title, but no
// accessible name. A screen reader announces an unnamed dialog as just
// "dialog" on open, so the user cannot tell its purpose. The dialog must have
// a resolvable accessible name: aria-labelledby pointing at a real, visible
// title element (or a non-empty aria-label).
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

const MESSAGE = { id: 'msg-1', author_username: 'alice', content: 'hello' };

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

test('Forward Message dialog opens with a resolvable accessible name', async () => {
    document.getElementById('forward-modal')?.remove();
    await showForwardModal(MESSAGE);

    const dialog = document.querySelector('#forward-modal [role="dialog"]');
    assert.ok(dialog, 'dialog exists');

    const name = resolveAccessibleName(dialog);
    assert.equal(Boolean(name), true,
        `dialog must expose an accessible name, resolved ${JSON.stringify(name)}`);
});
