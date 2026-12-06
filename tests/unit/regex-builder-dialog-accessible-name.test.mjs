// A11y regression: the Regex Tester (re2) dialog in server-extras.js opens
// directly (it does not go through the shared openModal helper). It exposed
// role="dialog" and aria-modal="true" but no accessible name, so a screen
// reader announced a bare "dialog" even though it has a visible <h2> title.
// Name it from that visible heading, consistent with the other self-managed
// dialogs (bookmarks, forward, new thread, PlexiSum panels, etc.).
//
// Assertions are scalar/attribute only -- a single resolved name string and
// attribute values -- so the test never deep-diffs a happy-dom DOM object.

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

const { openRegexBuilder } = await import(
    '../../src/js/modules/servers/parts/server-extras.js'
);

/**
 * Resolve the accessible name the way assistive tech would: aria-labelledby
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

test('Regex Tester dialog exposes a resolvable accessible name from its visible title', () => {
    document.getElementById('regex-builder-modal')?.remove();
    openRegexBuilder();

    const dialog = document.getElementById('regex-builder-modal');
    assert.ok(dialog, 'dialog exists');
    assert.equal(dialog.getAttribute('role'), 'dialog', 'dialog exposes role=dialog');
    assert.equal(dialog.getAttribute('aria-modal'), 'true', 'dialog is modal');

    const name = resolveAccessibleName(dialog);
    assert.equal(Boolean(name), true,
        `dialog must expose an accessible name, resolved ${JSON.stringify(name)}`);
    assert.equal(name, 'Regex Tester (re2)',
        `name must resolve to the visible title, got ${JSON.stringify(name)}`);
});
