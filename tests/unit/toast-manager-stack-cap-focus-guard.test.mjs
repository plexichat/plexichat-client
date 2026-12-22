/**
 * Stack-cap interaction guard for the action-toast manager.
 *
 * ui/toast-manager.js pauses a toast's auto-dismiss clock while it is hovered
 * or contains focus, but its `while (toasts.size > limit)` eviction removed the
 * oldest entry regardless. A burst therefore dropped the toast (or the Undo /
 * Retry button) the user was interacting with and stranded focus on <body>
 * (WCAG 2.2.1 / 2.4.3). Eviction must skip interactive toasts.
 *
 * Scalar/attribute assertions only: no happy-dom deep diffs.
 */
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createToastManager } = await import('../../src/js/ui/toast-manager.js');

const managers = [];

afterEach(() => {
    managers.forEach((manager) => manager.destroy());
    managers.length = 0;
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

function makeManager(options) {
    const manager = createToastManager(options);
    managers.push(manager);
    return manager;
}

test('the stack cap never evicts a toast that contains focus', () => {
    // defaultDuration 0: no timers, the pause guard is the only variable.
    const manager = makeManager({ maxToasts: 2, defaultDuration: 0 });
    const first = manager.show({ message: 'first', actionLabel: 'Undo', onAction() {} });
    manager.show({ message: 'second' });
    const action = first.element.querySelector('.pcx-toast-action');
    assert.ok(action, 'the action button exists');
    action.focus();
    assert.equal(document.activeElement === action, true, 'precondition: action button has focus');

    manager.show({ message: 'third' });

    assert.equal(manager.size, 2, 'the cap still holds');
    assert.equal(first.element.isConnected, true, 'the focused toast survived');
    assert.equal(document.activeElement === action, true, 'focus was not stranded on <body>');
});

test('the stack cap never evicts a hovered toast', () => {
    const manager = makeManager({ maxToasts: 2, defaultDuration: 0 });
    const first = manager.show({ message: 'first' });
    manager.show({ message: 'second' });
    first.element.dispatchEvent(new window.Event('mouseenter'));

    manager.show({ message: 'third' });

    assert.equal(manager.size, 2);
    assert.equal(first.element.isConnected, true, 'the toast under the pointer survived');
});

test('idle toasts are still evicted at the cap', () => {
    const manager = makeManager({ maxToasts: 2, defaultDuration: 0 });
    const first = manager.show({ message: 'first' });
    manager.show({ message: 'second' });
    manager.show({ message: 'third' });
    assert.equal(manager.size, 2, 'the cap is enforced');
    assert.equal(first.element.isConnected, false, 'plain burst eviction is unchanged');
});
