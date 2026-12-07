// A11y regression: the self-managed "Bookmarks" dialog is a role="dialog" that
// does not go through the shared dialog service. It has a visible <h2> title,
// but without a resolvable accessible name a screen reader announces it as
// just "dialog". The dialog must expose aria-labelledby pointing at its real,
// visible title (reusing the existing text).
//
// Assertions are scalar/boolean (a single resolved name string) so the test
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

globalThis.AppState = { currentChannel: { id: 'channel-1' } };
globalThis.PlexiAPI = { listBookmarks: async () => ({ bookmarks: [] }) };
window.PlexiAPI = globalThis.PlexiAPI;
window.BoundedList = { dispose() {}, render() {} };
window.showToast = () => {};
globalThis.showToast = window.showToast;

const { showBookmarksModal } = await import(
    '../../src/js/features/bookmarks.js'
);

/**
 * Resolve the accessible name the way assistive tech would: aria-labelledby to
 * a real, visible element wins; otherwise a non-empty aria-label. A dangling id
 * reference resolves to no name.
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

test('Bookmarks dialog opens with a resolvable accessible name', async () => {
    document.getElementById('bookmarks-modal')?.remove();
    await showBookmarksModal();

    const dialog = document.querySelector('#bookmarks-modal [role="dialog"]');
    assert.ok(dialog, 'dialog exists');

    const name = resolveAccessibleName(dialog);
    assert.equal(Boolean(name), true,
        `dialog must expose an accessible name, resolved ${JSON.stringify(name)}`);
    assert.equal(name, 'Bookmarks',
        `name must resolve to the visible title, got ${JSON.stringify(name)}`);
});
