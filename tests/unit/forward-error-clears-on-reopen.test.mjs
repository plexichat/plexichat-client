// Regression (WCAG 4.1.3, stale live-region content): the Forward dialog is
// created once and reused for every message. A refused forward leaves its
// reason in the assertive #forward-error region and keeps aria-invalid /
// aria-describedby on the target select. Closing and reopening the dialog
// re-focused that select, so assistive tech re-read the previous attempt's
// failure before the user did anything. Reopening must clear the stale message
// and the field's invalid/described-by state. Scalar/attribute assertions
// only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.Event = win.Event;
globalThis.HTMLElement = win.HTMLElement;
globalThis.AppState = { servers: [], channels: {} };
win.AppState = globalThis.AppState;
const toasts = [];
const showToast = (message, type) => { toasts.push({ message, type }); };
globalThis.showToast = showToast;
win.showToast = showToast;
globalThis.PlexiAPI = {
    async getDMChannels() { return [{ id: 'dm-1', name: 'General' }]; },
    async forwardMessage() { return {}; },
};
win.PlexiAPI = globalThis.PlexiAPI;

const { showForwardModal } = await import('../../src/js/features/forward.js');

test('reopening the Forward dialog clears the previous failure from the live region', async () => {
    await showForwardModal({ id: 'm1', author_username: 'u', content: 'c' });
    const select = document.getElementById('forward-target');
    const error = document.getElementById('forward-error');
    const btn = document.getElementById('confirm-forward-btn');

    select.value = '';
    btn.onclick();
    await new Promise((resolve) => globalThis.setImmediate(resolve));
    assert.equal(error.textContent, 'Select a target conversation before forwarding.');
    assert.equal(select.getAttribute('aria-invalid'), 'true');

    // Close and reopen the retained dialog for another message.
    document.getElementById('forward-modal')._close();
    await showForwardModal({ id: 'm2', author_username: 'u', content: 'c2' });

    assert.equal(error.textContent, '', 'stale failure is not left in the assertive region');
    assert.equal(select.hasAttribute('aria-invalid'), false, 'stale invalid flag is cleared');
    const ids = (select.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    assert.equal(ids.includes('forward-error'), false, 'stale described-by link is cleared');
    select.focus();
    assert.equal(document.activeElement === select, true, 'the target is still focusable after reopen');
});
