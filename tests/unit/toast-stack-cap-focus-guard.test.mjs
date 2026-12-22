/**
 * Stack-cap interaction guard for the canonical one-shot toast helper.
 *
 * ui/toast.js pauses a toast's auto-dismiss clock while it is hovered or
 * contains focus (WCAG 2.2.1), but the cap that retires the oldest entry did
 * not consult that pause. A burst of notifications therefore removed the very
 * toast a pointer user was reading (or the close button a keyboard user had
 * focused): the message vanished mid-read and focus was stranded on <body>
 * (WCAG 2.4.3). Eviction must skip interactive toasts; the overflow that
 * creates is bounded by the interaction sources and drains when they end.
 *
 * Scalar/attribute assertions only: no happy-dom deep diffs.
 */
import test, { afterEach, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { showToast } = await import('../../src/js/ui/toast.js');

beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
    // Release every pause source, then drain the live + fade timers so the
    // module-level tracking list is empty for the next test.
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

test('when every toast is paused the cap yields instead of dropping one', () => {
    fill();
    for (const toast of toasts()) toast.dispatchEvent(new window.Event('mouseenter'));

    showToast('ninth', 'info');

    assert.equal(toasts().length, 9, 'no idle toast exists, so nothing is evicted');
    for (const toast of toasts()) toast.dispatchEvent(new window.Event('mouseleave'));
    mock.timers.tick(3000);
    mock.timers.tick(400);
    assert.equal(toasts().length, 0, 'the overflow drains once the interactions end');
});

test('idle toasts are still evicted at the cap', () => {
    fill();
    const oldest = toasts()[0];
    showToast('ninth', 'info');
    assert.equal(oldest.isConnected, false, 'plain burst eviction is unchanged');
    assert.equal(toasts().length, 8);
});
