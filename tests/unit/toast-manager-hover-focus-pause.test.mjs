/**
 * Hover/focus pause regression for the action-toast manager.
 *
 * ui/toast-manager.js armed a fixed auto-dismiss timer and never cleared it
 * on hover or focus, unlike ui/toast.js and toast-center.js. An action toast
 * (Undo / Retry) therefore vanished while a pointer user was still reading
 * it or a keyboard user was tabbing toward its action button — removing the
 * focused node mid-interaction (WCAG 2.2.1). Assertions stay scalar only:
 * no DOM deep-diff.
 */
import test, { afterEach, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createToastManager } = await import('../../src/js/ui/toast-manager.js');

const managers = [];

beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
    mock.timers.reset();
    managers.forEach((manager) => manager.destroy());
    managers.length = 0;
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

function makeManager(options) {
    const manager = createToastManager(options);
    managers.push(manager);
    return manager;
}

const tick = (ms) => mock.timers.tick(ms);
const mouse = (type) => new window.Event(type);

test('hover pauses auto-dismiss and mouseleave resumes it', () => {
    const manager = makeManager({ defaultDuration: 1000 });
    const toast = manager.show({
        message: 'Message deleted',
        actionLabel: 'Undo',
        onAction() {},
    });
    assert.equal(manager.size, 1);

    toast.element.dispatchEvent(mouse('mouseenter'));
    tick(10000); // well past the 1s lifetime
    assert.equal(manager.size, 1, 'hovered toast is not auto-dismissed');
    assert.equal(toast.element.isConnected, true);
    assert.equal(document.body.contains(toast.element), true);

    toast.element.dispatchEvent(mouse('mouseleave'));
    tick(999);
    assert.equal(manager.size, 1, 'resume restarts the full delay');
    tick(1);
    assert.equal(manager.size, 0, 'dismiss resumes on mouseleave');
    assert.equal(toast.element.isConnected, false);
});

test('focus inside pauses auto-dismiss, including mouseleave while focused', () => {
    const manager = makeManager({ defaultDuration: 1000 });
    const toast = manager.show({
        message: 'Upload failed',
        actionLabel: 'Retry',
        onAction() {},
    });
    const action = toast.element.querySelector('.pcx-toast-action');
    assert.ok(action, 'action button exists');

    action.focus();
    // Identity check, not a DOM-node deep comparison (assert.equal on two
    // elements trips the no-dom-deepdiff guard).
    assert.ok(document.activeElement === action, 'the action button holds focus');
    tick(10000);
    assert.equal(manager.size, 1, 'focused toast is not auto-dismissed mid-tab');

    // Pointer leaving must not resume the clock while keyboard focus remains.
    toast.element.dispatchEvent(mouse('mouseenter'));
    toast.element.dispatchEvent(mouse('mouseleave'));
    tick(10000);
    assert.equal(manager.size, 1, 'mouseleave does not resume while focus is inside');

    action.blur();
    tick(1000);
    assert.equal(manager.size, 0, 'dismiss resumes once focus and hover are gone');
});

test('action button stays activatable after the original lifetime would have fired', () => {
    const manager = makeManager({ defaultDuration: 1000 });
    const seen = [];
    const toast = manager.show({
        message: 'Message deleted',
        actionLabel: 'Undo',
        onAction: (id) => seen.push(id),
    });
    const action = toast.element.querySelector('.pcx-toast-action');

    action.focus();
    tick(5000); // the pre-fix timer would have removed the toast by now
    assert.equal(action.isConnected, true, 'focused action button was not removed');
    action.click();
    assert.deepEqual(seen, [toast.id], 'keyboard-focused action still fires with the toast id');
    assert.equal(manager.size, 0);
});
