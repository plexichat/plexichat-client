/**
 * Accessibility regression for the settings one-shot toast helper.
 *
 * The settings surface routes error text (tokens, ids, URLs) through its own
 * copy of showToast. It used the same blanket 3s lifetime as routine status
 * messages and appended a fresh assertive node on every retry, so a slow reader
 * lost the message and a burst re-announced the same failure repeatedly. Keep
 * the helper at parity with the canonical ui/toast.js: 8s for errors, live
 * de-duplication with a restarted read window, and cancelled eviction timers.
 *
 * Scalar/boolean assertions only — no happy-dom DOM deep-diffing.
 */
import test, { afterEach, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { showToast } = await import('../../src/js/settings/utils.js');

beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
    // Drain every tracked entry before reset(): reset alone leaves stale
    // entries that the dedupe lookup could match in the next test.
    mock.timers.tick(20000);
    mock.timers.tick(400);
    mock.timers.reset();
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

function container() {
    return document.getElementById('toast-container');
}

function liveCount() {
    const el = container();
    return el ? el.querySelectorAll('.toast').length : 0;
}

function lastToast() {
    const el = container();
    return el && el.lastElementChild;
}

test('error toasts stay readable past 3s and still auto-dismiss at 8s', () => {
    showToast('Authentication failed. Token abc123 expired.', 'error');
    const errorToast = lastToast();
    assert.equal(errorToast.getAttribute('role'), 'status', 'error stays an announceable live node');
    assert.equal(errorToast.getAttribute('aria-live'), 'assertive', 'errors interrupt');

    showToast('Saved', 'success');
    const successToast = lastToast();
    assert.equal(successToast.getAttribute('aria-live'), 'polite', 'success stays polite');

    mock.timers.tick(3500);
    assert.equal(errorToast.style.opacity, '', 'error is still fully visible at 3.5s');
    assert.equal(successToast.style.opacity, '0', 'success still fades at 3s');

    mock.timers.tick(4500);
    assert.equal(errorToast.style.opacity, '0', 'error fades at 8s');
    mock.timers.tick(400);
    assert.equal(liveCount(), 0, 'both nodes are removed after their fade');
});

test('repeated identical errors collapse to one toast and restart the read window', () => {
    for (let i = 0; i < 6; i += 1) showToast('Gateway timeout — please retry', 'error');
    assert.equal(liveCount(), 1, 'six rapid identical errors must not stack');
    const toast = lastToast();
    assert.equal(toast.textContent, 'Gateway timeout — please retry');
    assert.equal(toast.getAttribute('aria-live'), 'assertive');

    mock.timers.tick(7000);
    showToast('Gateway timeout — please retry', 'error');
    assert.equal(liveCount(), 1, 'the repeat does not append another live node');
    mock.timers.tick(2000);
    assert.equal(toast.style.opacity, '', 'the repeat restarted the 8s window');
    mock.timers.tick(6000);
    assert.equal(toast.style.opacity, '0', 'it fades 8s after the repeat');
    mock.timers.tick(400);
    assert.equal(liveCount(), 0);
});

test('distinct messages and types are never deduped', () => {
    showToast('Gateway timeout', 'error');
    showToast('Gateway timeout', 'warning');
    showToast('Saved', 'success');
    assert.equal(liveCount(), 3, 'only identical message+type pairs collapse');
});
