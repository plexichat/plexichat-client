// A11y regression: the self-managed "Onboarding Presets" dialog is a
// role="dialog" with aria-modal that does not go through a helper supplying a
// name. It has a visible <h2> title, but without a resolvable accessible name
// a screen reader announces it as just "dialog". The dialog must expose
// aria-labelledby pointing at its real, visible title (reusing existing text).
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
globalThis.PlexiAPI = {
    listOnboardingPresets: async () => ({ presets: [] }),
};
globalThis.showToast = () => {};
window.PlexiAPI = globalThis.PlexiAPI;
window.showToast = globalThis.showToast;

const { showOnboardingPresets } = await import(
    '../../src/js/features/onboarding.js'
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

test('Onboarding Presets dialog opens with a resolvable accessible name', async () => {
    document.getElementById('onboarding-presets-modal')?.remove();
    await showOnboardingPresets('server-1');

    const dialog = document.querySelector('#onboarding-presets-modal [role="dialog"]');
    assert.ok(dialog, 'dialog exists');

    const name = resolveAccessibleName(dialog);
    assert.equal(Boolean(name), true,
        `dialog must expose an accessible name, resolved ${JSON.stringify(name)}`);
    assert.equal(name, 'Onboarding Presets',
        `name must resolve to the visible title, got ${JSON.stringify(name)}`);
});
