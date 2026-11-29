/**
 * Focus-impact regression for the canonical one-shot toast helper.
 *
 * ui/toast.js used to auto-dismiss on a fixed timer even while a keyboard user
 * had focus on the toast's close button. The message vanished mid-read and the
 * focused node was removed, stranding focus on <body> (WCAG 2.2.1 / 2.4.3).
 * toast-center.js already pauses its clock on hover/focus; the one-shot helper
 * must do the same. Assertions stay scalar/attribute-only: no DOM deep-diff.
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
    // Drain live + fade timers so the module-level tracking list is clean.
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

function mouse(type) {
    const event = new window.Event(type);
    return event;
}

test('auto-dismiss pauses while the close button has focus, then resumes on blur', () => {
    showToast('Saved', 'success');
    const toast = lastToast();
    const close = closeButton(toast);
    assert.ok(close, 'a keyboard-reachable close button exists');

    close.focus();
    assert.ok(document.activeElement === close, 'the close button took focus');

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
    showToast('Synced', 'info');
    const toast = lastToast();

    toast.dispatchEvent(mouse('mouseenter'));
    mock.timers.tick(10000);
    assert.equal(toast.isConnected, true, 'a hovered toast never auto-dismisses');
    assert.notEqual(toast.style.opacity, '0');

    toast.dispatchEvent(mouse('mouseleave'));
    mock.timers.tick(3000);
    assert.equal(toast.style.opacity, '0', 'the clock resumes on mouseleave');
});

test('a dedupe repeat of a focused toast does not re-arm its paused timer', () => {
    showToast('Invite link copied!', 'success');
    const toast = lastToast();
    closeButton(toast).focus();

    mock.timers.tick(10000); // lifetime elapsed, but focus keeps it alive
    showToast('Invite link copied!', 'success'); // polite re-announce, deduped
    mock.timers.tick(10000);

    assert.ok(lastToast() === toast, 'still the same single toast');
    assert.equal(toast.isConnected, true);
    assert.notEqual(toast.style.opacity, '0', 'the repeat did not dismiss a focused toast');

    closeButton(toast).blur();
    mock.timers.tick(3000);
    assert.equal(toast.style.opacity, '0', 'it dismisses once focus leaves');
});
