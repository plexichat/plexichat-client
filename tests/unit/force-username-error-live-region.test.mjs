/**
 * A11y regression (WCAG 4.1.3 Status Messages): the forced username dialog's
 * inline #forced-username-error is the only feedback for the async
 * PlexiAPI.updateMe round-trip ("Username is required" / network error copy).
 * It used to be a plain <div class="error-message"> with no live-region
 * semantics, so a failed submit was never announced. It is now an assertive
 * alert. Scalar / attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://app.example/app.html' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.PlexiAPI = globalThis.PlexiAPI || {};

const { showForceUsernameChangeModal } = await import('../../src/js/ui/modal.js');

function openError() {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    showForceUsernameChangeModal();
    return document.getElementById('forced-username-error');
}

test('forced username error announces async submit failures as an assertive alert', () => {
    const error = openError();
    assert.ok(error, 'the forced username error element exists');
    assert.equal(error.getAttribute('role'), 'alert');
    assert.equal(error.getAttribute('aria-live'), 'assertive');
});

test('forced username error has no nested or duplicate announcer', () => {
    const error = openError();
    assert.equal(
        error.querySelectorAll('[aria-live], [role="status"], [role="alert"]').length,
        0,
        'exactly one live region, no nested status/alert nodes',
    );
});
