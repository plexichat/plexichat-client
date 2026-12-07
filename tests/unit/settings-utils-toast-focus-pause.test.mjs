/**
 * Focus/hover pause regression for the settings one-shot toast helper.
 *
 * `settings/utils.js` ships a separate copy of the toast helper used by the
 * settings surface. Unlike ui/toast.js, toast-manager.js and toast-center.js it
 * armed a fixed auto-dismiss timer and never paused on hover or focus, so a
 * keyboard user who tabbed to the close button had the toast (and the focused
 * node) removed mid-interaction, stranding focus on <body> (WCAG 2.2.1 /
 * 2.4.3). The clock must pause while either source is inside, resume only once
 * both are gone, and a deduped repeat must not re-arm a paused toast.
 *
 * Assertions stay scalar/attribute-only: no happy-dom DOM deep-diff.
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
    // Drain live + fade timers so the module-level tracking list is clean
    // before the next test (a paused toast is always resumed by each test).
    mock.timers.tick(30000);
    mock.timers.reset();
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

function lastToast() {
    const container = document.getElementById('toast-container');
    return container ? container.lastElementChild : null;
}

function closeButton(toast) {
    return toast.querySelector('button[aria-label="Dismiss notification"]');
}

const mouse = (type) => new window.Event(type);

test('auto-dismiss pauses while the close button has focus, then resumes on blur', () => {
    showToast('Appearance saved', 'success');
    const toast = lastToast();
    const close = closeButton(toast);
    assert.ok(close, 'a keyboard-reachable close button exists');

    close.focus();
    assert.equal(document.activeElement, close, 'the close button took focus');

    mock.timers.tick(10000); // well past the 3s success lifetime
    assert.equal(toast.isConnected, true, 'the focused toast is still in the DOM');
    assert.notEqual(toast.style.opacity, '0', 'the focused toast was not faded out');

    close.blur();
    mock.timers.tick(3000);
    assert.equal(toast.style.opacity, '0', 'dismiss resumes once focus leaves');
    mock.timers.tick(400);
    assert.equal(toast.isConnected, false, 'the toast is removed after the fade');
});

test('hover pauses auto-dismiss and mouseleave resumes it', () => {
    showToast('Theme applied', 'info');
    const toast = lastToast();

    toast.dispatchEvent(mouse('mouseenter'));
    mock.timers.tick(10000);
    assert.equal(toast.isConnected, true, 'a hovered toast never auto-dismisses');
    assert.notEqual(toast.style.opacity, '0');

    toast.dispatchEvent(mouse('mouseleave'));
    mock.timers.tick(3000);
    assert.equal(toast.style.opacity, '0', 'the clock resumes on mouseleave');
});

test('mouseleave does not resume the clock while focus is still inside', () => {
    showToast('Synced', 'info');
    const toast = lastToast();
    const close = closeButton(toast);

    close.focus();
    toast.dispatchEvent(mouse('mouseenter'));
    toast.dispatchEvent(mouse('mouseleave')); // pointer leaves, keyboard stays

    mock.timers.tick(10000);
    assert.equal(toast.isConnected, true, 'focus keeps the toast alive after mouseleave');
    assert.notEqual(toast.style.opacity, '0');

    close.blur();
    mock.timers.tick(3000);
    assert.equal(toast.style.opacity, '0', 'it dismisses once focus and hover are gone');
    mock.timers.tick(400);
    assert.equal(toast.isConnected, false);
});

test('a dedupe repeat of a focused toast does not re-arm its paused timer', () => {
    showToast('Link copied!', 'success');
    const toast = lastToast();
    const close = closeButton(toast);

    close.focus();
    mock.timers.tick(10000); // lifetime elapsed, but focus keeps it alive
    showToast('Link copied!', 'success'); // polite re-announce, deduped
    mock.timers.tick(10000);

    assert.equal(lastToast(), toast, 'still the same single toast');
    assert.equal(toast.isConnected, true);
    assert.notEqual(toast.style.opacity, '0', 'the repeat did not dismiss a focused toast');

    close.blur();
    mock.timers.tick(3000);
    assert.equal(toast.style.opacity, '0', 'it dismisses once focus leaves');
});
