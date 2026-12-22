/**
 * Stack-cap interaction guard for the settings one-shot toast helper.
 *
 * settings/utils.js mirrors ui/toast.js: it pauses a toast's auto-dismiss
 * clock while hovered or focused, but its cap evicted the oldest tracked entry
 * unconditionally. A burst removed the toast the user was reading or the close
 * button they had focused, stranding focus on <body> (WCAG 2.2.1 / 2.4.3).
 * Eviction must skip interactive toasts; overflow is bounded and drains when
 * the interaction ends.
 *
 * Scalar/attribute assertions only: no happy-dom deep diffs.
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
    for (const toast of Array.from(document.querySelectorAll('.toast'))) {
        toast.dispatchEvent(new window.Event('mouseleave'));
    }
    const focused = document.activeElement;
    if (focused && typeof focused.blur === 'function') focused.blur();
    mock.timers.tick(30000);
    mock.timers.tick(400);
    mock.timers.reset();
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

function toasts() {
    return Array.from(document.querySelectorAll('.toast'));
}

function closeButton(toast) {
    return toast.querySelector('button[aria-label="Dismiss notification"]');
}

function fill() {
    for (let i = 0; i < 8; i += 1) showToast(`message ${i}`, 'info');
    assert.equal(toasts().length, 8, 'the stack starts at its cap');
}

test('the cap never evicts the toast that contains focus', () => {
    fill();
    const focused = toasts()[0];
    const close = closeButton(focused);
    close.focus();
    assert.equal(document.activeElement === close, true, 'precondition: close button has focus');

    showToast('ninth', 'info');

    assert.equal(focused.isConnected, true, 'the focused toast survived the burst');
    assert.equal(document.activeElement === close, true, 'focus was not stranded on <body>');
    assert.equal(toasts().length, 8, 'the cap still holds by retiring an idle toast');
});

test('the cap never evicts a hovered toast', () => {
    fill();
    const hovered = toasts()[0];
    hovered.dispatchEvent(new window.Event('mouseenter'));

    showToast('ninth', 'info');

    assert.equal(hovered.isConnected, true, 'the toast under the pointer survived the burst');
    assert.equal(toasts().length, 8);
});

test('idle toasts are still evicted at the cap', () => {
    fill();
    const oldest = toasts()[0];
    showToast('ninth', 'info');
    assert.equal(oldest.isConnected, false, 'plain burst eviction is unchanged');
    assert.equal(toasts().length, 8);
});
