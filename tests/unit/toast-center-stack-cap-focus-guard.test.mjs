/**
 * Visible-cap interaction guard for the promise-backed toast center.
 *
 * ui/toast-center.js pauses a toast's auto-dismiss clock while it is hovered
 * or contains focus, but enforceLimit() dismissed the lowest-priority / oldest
 * entry regardless. A burst therefore removed the toast (or close button) the
 * user was interacting with and stranded focus on <body> (WCAG 2.2.1 / 2.4.3).
 * The cap must skip interactive toasts.
 *
 * Scalar/attribute assertions only: no happy-dom deep diffs.
 */
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createToastManager } = await import('../../src/js/ui/toast-center.js');

const managers = [];

afterEach(() => {
    managers.forEach((manager) => manager.clear());
    managers.length = 0;
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

function makeManager(options = {}) {
    const container = window.document.createElement('div');
    const announcer = window.document.createElement('div');
    window.document.body.append(container, announcer);
    const manager = createToastManager({
        doc: window.document,
        container,
        announcer,
        maxVisible: 2,
        ...options,
    });
    managers.push(manager);
    return manager;
}

test('the visible cap never evicts a toast that contains focus', () => {
    const manager = makeManager();
    const first = manager.show('first', { duration: 0 });
    manager.show('second', { duration: 0 });
    const close = first.element.querySelector('.pcx-toast-close');
    assert.ok(close, 'the close button exists');
    close.focus();
    assert.equal(document.activeElement === close, true, 'precondition: close button has focus');

    manager.show('third', { duration: 0 });

    assert.equal(manager.getToasts().length, 2, 'the cap still holds');
    assert.equal(manager.getToasts().includes(first.id), true, 'the focused toast survived');
    assert.equal(document.activeElement === close, true, 'focus was not stranded on <body>');
});

test('the visible cap never evicts a hovered toast', () => {
    const manager = makeManager();
    const first = manager.show('first', { duration: 0 });
    manager.show('second', { duration: 0 });
    first.element.dispatchEvent(new window.Event('mouseenter'));

    manager.show('third', { duration: 0 });

    assert.equal(manager.getToasts().length, 2);
    assert.equal(manager.getToasts().includes(first.id), true, 'the toast under the pointer survived');
});

test('idle toasts are still evicted at the cap', () => {
    const manager = makeManager();
    const first = manager.show('first', { duration: 0 });
    manager.show('second', { duration: 0 });
    manager.show('third', { duration: 0 });
    assert.equal(manager.getToasts().length, 2, 'the cap is enforced');
    assert.equal(manager.getToasts().includes(first.id), false, 'plain burst eviction is unchanged');
});
