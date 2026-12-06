// A11y regression: the self-managed "Scheduled Messages" dialog is a
// role="dialog" that does not go through the shared dialog service. It has a
// visible <h2> title, but without a resolvable accessible name a screen reader
// announces it as just "dialog" (flagged as N2255). The dialog must expose
// aria-labelledby pointing at its real, visible title (reusing the existing
// text), consistent with the Bookmarks / Push / Profile / Forward dialogs.
//
// Assertions are scalar/boolean (attribute strings and a single resolved name
// string) so the test never deep-diffs a happy-dom DOM object.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Node = win.Node;
globalThis.Event = win.Event;

globalThis.AppState = {
    currentChannel: { id: 'chan-1' },
    currentUser: { id: 'user-1' },
};
win.AppState = globalThis.AppState;
globalThis.PlexiAPI = {
    listScheduledMessages: async () => ({ scheduled_messages: [] }),
};
win.PlexiAPI = globalThis.PlexiAPI;
const showToast = () => {};
globalThis.showToast = showToast;
win.showToast = showToast;

const { showScheduledMessagesModal } = await import(
    '../../src/js/features/scheduled.js'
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

test('Scheduled Messages dialog points aria-labelledby at its existing visible title', async () => {
    document.getElementById('scheduled-messages-modal')?.remove();
    await showScheduledMessagesModal();

    const dialog = document.querySelector('#scheduled-messages-modal [role="dialog"]');
    assert.ok(dialog, 'dialog exists');

    // Ratchet on the attribute itself: the dialog must name its visible title,
    // and the referenced element must actually exist in the document.
    const labelledBy = dialog.getAttribute('aria-labelledby');
    assert.equal(labelledBy, 'scheduled-messages-modal-title',
        `aria-labelledby must reference the visible title, got ${JSON.stringify(labelledBy)}`);
    assert.equal(Boolean(document.getElementById('scheduled-messages-modal-title')), true,
        'aria-labelledby target element exists');
});

test('Scheduled Messages dialog opens with a resolvable accessible name', async () => {
    const modal = document.getElementById('scheduled-messages-modal');
    assert.ok(modal, 'the cached modal from the first open is reused');
    const dialog = modal.querySelector('[role="dialog"]');

    const name = resolveAccessibleName(dialog);
    assert.equal(Boolean(name), true,
        `dialog must expose an accessible name, resolved ${JSON.stringify(name)}`);
    assert.equal(name, 'Scheduled Messages',
        `name must resolve to the visible title, got ${JSON.stringify(name)}`);
});
