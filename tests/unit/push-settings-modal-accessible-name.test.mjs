// A11y regression: the self-managed "Push Notifications" settings dialog is a
// role="dialog" that does not go through the shared dialog service. It has a
// visible <h2> title, but without a resolvable accessible name a screen reader
// announces it as just "dialog". The dialog must expose aria-labelledby
// pointing at its real, visible title (reusing the existing text).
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

globalThis.PlexiAPI = { listPushTokens: async () => ({ tokens: [] }) };
window.PlexiAPI = globalThis.PlexiAPI;
// push.js calls these as bare globals (installed by the app's UI bootstrap).
globalThis.renderLoadingBlock = () => '<div class="loading"></div>';
window.renderLoadingBlock = globalThis.renderLoadingBlock;
window.renderSpinner = () => '<span class="spinner"></span>';
window.showToast = () => {};
globalThis.showToast = window.showToast;

const { showPushSettingsModal } = await import(
    '../../src/js/features/push.js'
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

test('Push Notifications dialog opens with a resolvable accessible name', async () => {
    document.getElementById('push-settings-modal')?.remove();
    await showPushSettingsModal();

    const dialog = document.querySelector('#push-settings-modal [role="dialog"]');
    assert.ok(dialog, 'dialog exists');

    const name = resolveAccessibleName(dialog);
    assert.equal(Boolean(name), true,
        `dialog must expose an accessible name, resolved ${JSON.stringify(name)}`);
    assert.equal(name, 'Push Notifications',
        `name must resolve to the visible title, got ${JSON.stringify(name)}`);
});
