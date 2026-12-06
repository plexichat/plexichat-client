// UX-9 regression: the message-search modal (and its combobox/listbox pair) is
// reused across opens. Hiding the suggestion popup on reopen must also reset
// aria-expanded; otherwise the input reports an expanded combobox whose
// controlled listbox is hidden and empty. Scalar attribute assertions only --
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;

globalThis.AppState = {
    currentUser: { id: 'u1' },
    currentChannel: { id: 'chan-1' },
    currentServer: null,
};
window.AppState = globalThis.AppState;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;
window.PlexiAPI = {};
globalThis.PlexiAPI = window.PlexiAPI;
window.searchMessages = async () => [];
globalThis.searchMessages = window.searchMessages;

await import('../../src/js/modules/messages/message-ui.js');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('reopening message search collapses the combobox with its listbox', async () => {
    document.body.innerHTML = '';
    window.MessageUI.showSearchModal();
    const modal = document.getElementById('search-modal');
    const input = document.getElementById('search-input');
    const list = document.getElementById('search-suggestions');

    // Open the popup via the local filter-hint fallback (no API stub needed).
    input.value = 'from:';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await wait(250);
    assert.equal(input.getAttribute('aria-expanded'), 'true', 'precondition: combobox expanded');
    assert.equal(list.classList.contains('hidden'), false, 'precondition: listbox visible');
    assert.equal(list.querySelectorAll('.sugg-item').length > 0, true, 'precondition: options mounted');

    // Dismiss through the close control. This harness has no central modal
    // handler, so the modal's own listener is the only close path under test.
    modal.querySelector('[data-close]').dispatchEvent(new window.Event('click', { bubbles: true }));
    assert.equal(modal.classList.contains('hidden'), true, 'modal dismissed');
    assert.equal(document.getElementById('search-modal') === modal, true, 'modal element is reused');

    window.MessageUI.showSearchModal();
    const reopenedInput = document.getElementById('search-input');
    const reopenedList = document.getElementById('search-suggestions');
    assert.equal(reopenedInput.getAttribute('aria-expanded'), 'false', 'combobox collapsed on reopen');
    assert.equal(reopenedList.classList.contains('hidden'), true, 'listbox hidden on reopen');
    assert.equal(reopenedList.querySelectorAll('.sugg-item').length, 0, 'stale options cleared on reopen');
    assert.equal(document.getElementById('search-results').textContent.includes('Type to search messages'), true,
        'genuine empty state preserved on reopen');
});
