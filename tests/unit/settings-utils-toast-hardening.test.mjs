/**
 * Regression coverage for the settings module's one-shot toast helper.
 *
 * `showToast` appends to a shared `#toast-container`, so its `type` argument
 * must never become an arbitrary class list (UI redressing / aria-live desync),
 * the message must stay a text node, and a burst of notifications must not grow
 * the container without bound. The canonical ui/toast.js already enforces all
 * three; this helper is a separate copy used by the settings surface and must
 * not lag behind it.
 */
import test, { afterEach, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { showToast } = await import('../../src/js/settings/utils.js');

beforeEach(() => {
    // The helper's 3s fade timers are real setTimeout calls; drive them with
    // fake timers so the test process does not wait on wall-clock delays.
    mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
    mock.timers.reset();
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

function container() {
    return document.getElementById('toast-container');
}

function lastToast() {
    const el = container();
    return el && el.lastElementChild;
}

test('message is rendered as text, never parsed as HTML', () => {
    const payload = '<img src=x onerror="globalThis.__pwned=1">';
    showToast(payload, 'error');
    const toast = lastToast();
    assert.equal(toast.querySelector('img'), null, 'markup in a toast is not turned into elements');
    assert.equal(toast.textContent, payload, 'the raw string is preserved as text');
    assert.equal(globalThis.__pwned, undefined);
});

test('type is allowlisted so it cannot inject extra classes or desync aria-live', () => {
    showToast('ok', 'success');
    let toast = lastToast();
    assert.equal(toast.className, 'toast success');
    assert.equal(toast.getAttribute('aria-live'), 'polite');

    // A clobbered/derived type carrying spaces must not tack `hidden`,
    // `danger` or an attribute-breakout payload onto the live region.
    showToast('bad', 'error toast-dangerous stealth"); onmouseover="alert(1)');
    toast = lastToast();
    assert.equal(toast.className, 'toast info', 'unknown type falls back to info');
    assert.equal(toast.getAttribute('aria-live'), 'polite', 'no bogus assertive live region');
    assert.equal(toast.hasAttribute('onmouseover'), false);
    assert.equal(toast.classList.contains('hidden'), false, 'error cannot be hidden via a crafted type');

    showToast('real error', 'error');
    toast = lastToast();
    assert.equal(toast.className, 'toast error');
    assert.equal(toast.getAttribute('aria-live'), 'assertive', 'known error type still announced');
});

test('a burst of toasts is capped so the shared container cannot grow unbounded', () => {
    // No timers are advanced: every toast created here is still live, so the
    // container must never hold more than the one-shot helper's cap.
    for (let i = 0; i < 50; i += 1) showToast(`burst ${i}`, 'info');
    const el = container();
    assert.ok(el);
    assert.ok(el.children.length <= 8, `expected at most 8 live toasts, saw ${el.children.length}`);
    assert.equal(el.lastElementChild.textContent, 'burst 49', 'the newest toast survives');
});

test('expired toasts stop counting toward the cap over a long session', () => {
    // Fill the cap, let every toast expire, then fill it again. If the tracked
    // list were never pruned, the second batch would immediately evict itself.
    for (let i = 0; i < 8; i += 1) showToast(`first ${i}`, 'info');
    assert.equal(container().children.length, 8);

    mock.timers.tick(3000); // auto-dismiss timers fire (opacity 0)
    mock.timers.tick(300);  // fade-out timers remove the nodes
    assert.equal(container().children.length, 0, 'expired toasts left the container');

    for (let i = 0; i < 8; i += 1) showToast(`second ${i}`, 'info');
    assert.equal(container().children.length, 8, 'a fresh batch is not throttled by stale entries');
    assert.equal(container().lastElementChild.textContent, 'second 7');
});


// --- Manual dismissal (WCAG 2.1.1 keyboard + 2.2.1 timing) ---
function escapeKey() {
    const event = new window.Event('keydown', { bubbles: true });
    Object.defineProperty(event, 'key', { value: 'Escape' });
    return event;
}

test('close button is labelled, preserves the announcement and clears the error timer', () => {
    showToast('dismiss me', 'error');
    const toast = lastToast();
    const close = toast.querySelector('button[aria-label="Dismiss notification"]');
    assert.ok(close);
    assert.equal(close.type, 'button');
    assert.equal(toast.textContent, 'dismiss me');
    assert.equal(toast.getAttribute('role'), 'status');
    assert.equal(toast.getAttribute('aria-live'), 'assertive');
    close.click();
    mock.timers.tick(300);
    assert.equal(container().children.length, 0);
    mock.timers.tick(9000);
    assert.equal(container().children.length, 0, 'no late resurrection');
});

test('Escape removes the newest toast only and leaves focus untouched', () => {
    showToast('older');
    showToast('newer');
    const before = document.activeElement;
    document.dispatchEvent(escapeKey());
    mock.timers.tick(300);
    assert.equal(container().children.length, 1);
    assert.equal(container().lastElementChild.textContent, 'older');
    assert.ok(document.activeElement === before);
});

test('Escape waits for an open modal to close first', () => {
    showToast('behind modal');
    const modal = document.createElement('div');
    modal.className = 'modal';
    document.body.appendChild(modal);
    document.dispatchEvent(escapeKey());
    assert.equal(container().children.length, 1, 'modal owns Escape');
    modal.remove();
    document.dispatchEvent(escapeKey());
    mock.timers.tick(300);
    assert.equal(container().children.length, 0);
});
