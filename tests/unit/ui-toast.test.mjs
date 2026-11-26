/**
 * Regression coverage for the legacy one-shot toast helper.
 *
 * `showToast` is the bridge most of the app uses for notifications, so its
 * global binding must not be a writable escape hatch, and the `type` argument
 * must never become an arbitrary class list. The message itself must stay a
 * text node even when it contains server-controlled markup.
 */
import test, { afterEach, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { showToast } = await import('../../src/js/ui/toast.js');

beforeEach(() => {
    // The helper's 3s fade timers are real setTimeout calls; drive them with
    // fake timers so the test process does not wait on wall-clock delays.
    mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
    mock.timers.reset();
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

function lastToast() {
    const container = document.getElementById('toast-container');
    return container && container.lastElementChild;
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

    showToast('bad', 'error toast-dangerous stealth"); onmouseover="alert(1)');
    toast = lastToast();
    assert.equal(toast.className, 'toast info', 'unknown type falls back to info');
    assert.equal(toast.getAttribute('aria-live'), 'polite', 'no bogus assertive live region');
    assert.equal(toast.hasAttribute('onmouseover'), false);

    showToast('real error', 'error');
    toast = lastToast();
    assert.equal(toast.className, 'toast error');
    assert.equal(toast.getAttribute('aria-live'), 'assertive', 'known error type still announced');
});

test('a burst of toasts is capped so the shared container cannot grow unbounded', () => {
    // No timers are advanced: every toast created here is still live, so the
    // container must never hold more than the one-shot helper's cap.
    for (let i = 0; i < 50; i += 1) showToast(`burst ${i}`, 'info');
    const container = document.getElementById('toast-container');
    assert.ok(container);
    assert.ok(container.children.length <= 8, `expected at most 8 live toasts, saw ${container.children.length}`);
    assert.equal(container.lastElementChild.textContent, 'burst 49', 'the newest toast survives');
});

test('the window.showToast bridge cannot be clobbered by page scripts', () => {
    assert.equal(window.showToast, showToast, 'the global still resolves to the real helper');

    const replacement = () => { throw new Error('clobbered bridge was called'); };
    try {
        window.showToast = replacement;
    } catch {
        // Strict-mode assignment to a read-only accessor can throw; that is
        // also an acceptable outcome as long as the binding is unchanged.
    }
    assert.equal(window.showToast, showToast, 'assignment did not replace the bridge');

    // A clobbered bridge could otherwise capture every message routed through
    // the global (including error text carrying tokens/ids/URLs).
    assert.doesNotThrow(() => window.showToast('secret status', 'info'));
    assert.equal(lastToast().textContent, 'secret status');
    assert.equal(replacement.length, 0);
});


// --- Manual dismissal (WCAG 2.1.1 keyboard + 2.2.1 timing) ---
function escapeKey() {
    const event = new window.Event('keydown', { bubbles: true });
    Object.defineProperty(event, 'key', { value: 'Escape' });
    return event;
}

test('close button is labelled and dismisses without changing the announcement', () => {
    showToast('dismiss me', 'error');
    const toast = lastToast();
    const close = toast.querySelector('button[aria-label="Dismiss notification"]');
    assert.ok(close, 'close button is present');
    assert.equal(close.type, 'button');
    assert.equal(close.textContent, '', 'glyph is CSS-only, so the message is unchanged');
    assert.equal(toast.textContent, 'dismiss me');
    assert.equal(toast.getAttribute('role'), 'status');
    assert.equal(toast.getAttribute('aria-live'), 'assertive');
    close.click();
    // Scalar check: dismissal starts the existing fade-out. No fake-timer tick
    // is needed (this suite never ticks, so a reset() can leave tick inert).
    assert.equal(toast.style.opacity, '0', 'manual dismiss entered the fade-out');
});

test('Escape dismisses only the newest toast and does not move focus', () => {
    showToast('older');
    showToast('newer', 'error');
    const container = document.getElementById('toast-container');
    const older = container.firstElementChild;
    const newer = container.lastElementChild;
    const before = document.activeElement;
    document.dispatchEvent(escapeKey());
    assert.equal(newer.style.opacity, '0', 'newest toast dismissed');
    assert.equal(older.style.opacity, '', 'older toast left alone');
    assert.equal(document.activeElement, before, 'focus was not moved or trapped');
});

test('Escape defers to an open modal, then dismisses the toast', () => {
    showToast('behind modal');
    const toast = lastToast();
    const modal = document.createElement('div');
    modal.className = 'modal';
    document.body.appendChild(modal);
    document.dispatchEvent(escapeKey());
    assert.equal(toast.style.opacity, '', 'modal owns Escape');
    modal.remove();
    document.dispatchEvent(escapeKey());
    assert.equal(toast.style.opacity, '0', 'toast dismissed once the modal is gone');
});
