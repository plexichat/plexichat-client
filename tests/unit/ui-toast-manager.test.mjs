import test, { afterEach, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createToastManager, showActionToast, dismissAllToasts } = await import('../../src/js/ui/toast-manager.js');

const managers = [];
// Auto-dismiss timers are real setTimeout calls. Drive them with Node's fake
// timers so a tick is deterministic instead of racing a wall-clock sleep.
beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] });
});
afterEach(() => {
    mock.timers.reset();
    managers.forEach((manager) => manager.destroy());
    managers.length = 0;
    dismissAllToasts();
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

function makeManager(options) {
    const manager = createToastManager(options);
    managers.push(manager);
    return manager;
}

const tick = (ms) => mock.timers.tick(ms);

test('shows a dismissible toast that auto-dismisses', async () => {
    const manager = makeManager({ defaultDuration: 25 });
    const toast = manager.show({ message: 'Saved', type: 'success' });
    assert.equal(toast.element.getAttribute('role'), 'status');
    assert.equal(toast.element.querySelector('.pcx-toast-message').textContent, 'Saved');
    assert.equal(manager.size, 1);

    tick(60);
    assert.equal(manager.size, 0, 'auto-dismiss timer fired');
    assert.equal(document.body.contains(toast.element), false);
});

test('action toast forwards the id and dismisses itself', async () => {
    const manager = makeManager({ defaultDuration: 0 });
    let received;
    const toast = manager.show({
        message: 'Message deleted',
        actionLabel: 'Undo',
        onAction: (id) => { received = id; },
    });
    const button = toast.element.querySelector('.pcx-toast-action');
    assert.equal(button.textContent, 'Undo');
    button.click();
    assert.equal(received, toast.id);
    assert.equal(manager.size, 0);
});

test('manual dismiss clears the timer so a late tick cannot double-remove', async () => {
    const manager = makeManager({ defaultDuration: 20 });
    const toast = manager.show({ message: 'Working' });
    toast.dismiss();
    assert.equal(manager.dismiss(toast.id), false, 'already gone');
    tick(50);
    assert.equal(manager.size, 0);
});

test('stack is capped and newest toasts are kept', () => {
    const manager = makeManager({ maxToasts: 2, defaultDuration: 0 });
    const a = manager.show({ message: 'a' });
    const b = manager.show({ message: 'b' });
    const c = manager.show({ message: 'c' });
    assert.equal(manager.size, 2);
    assert.equal(manager.dismiss(a.id), false, 'oldest removed');
    assert.equal(manager.dismiss(b.id), true);
    assert.equal(manager.dismiss(c.id), true);
});

test('error toasts are assertive alerts', () => {
    const manager = makeManager({ defaultDuration: 0 });
    const toast = manager.show({ message: 'Failed', type: 'error' });
    assert.equal(toast.element.getAttribute('role'), 'alert');
    assert.equal(toast.element.getAttribute('aria-live'), 'assertive');
});

test('destroy clears timers and removes a self-created container', async () => {
    const manager = makeManager({ defaultDuration: 10 });
    manager.show({ message: 'one' });
    manager.show({ message: 'two' });
    manager.destroy();
    assert.equal(manager.size, 0);
    assert.equal(document.getElementById('toast-container'), null);
    tick(30);
});

test('shared showActionToast works and dismissAllToasts clears it', () => {
    const toast = showActionToast({ message: 'Shared', actionLabel: 'Retry', onAction() {} });
    assert.ok(toast.element);
    dismissAllToasts();
    assert.equal(toast.element.parentNode, null);
});


// --- Manual dismissal (WCAG 2.1.1 keyboard + 2.2.1 timing) ---
function escapeKey() {
    const event = new window.Event('keydown', { bubbles: true });
    Object.defineProperty(event, 'key', { value: 'Escape' });
    return event;
}

test('close button and Escape dismiss toasts without changing roles or timers', () => {
    const manager = makeManager({ defaultDuration: 0 });
    const a = manager.show({ message: 'a' });
    const b = manager.show({ message: 'b', type: 'error' });
    const closeA = a.element.querySelector('button[aria-label="Dismiss notification"]');
    const closeB = b.element.querySelector('button[aria-label="Dismiss notification"]');
    assert.ok(closeA && closeB);
    assert.equal(closeB.type, 'button');
    assert.equal(b.element.getAttribute('role'), 'alert');
    assert.equal(b.element.getAttribute('aria-live'), 'assertive');
    assert.equal(b.element.querySelector('.pcx-toast-message').textContent, 'b');
    const before = document.activeElement;
    document.dispatchEvent(escapeKey());
    assert.equal(manager.size, 1, 'newest toast dismissed');
    assert.notEqual(a.element.parentNode, null);
    assert.ok(document.activeElement === before, 'focus was not moved or trapped');
    closeA.click();
    assert.equal(manager.size, 0);
    tick(50);
    assert.equal(manager.size, 0, 'a late auto-dismiss cannot double-remove');
});

test('modal Escape takes precedence over toast dismissal', () => {
    const manager = makeManager({ defaultDuration: 0 });
    manager.show({ message: 'behind modal' });
    const modal = document.createElement('div');
    modal.className = 'modal';
    document.body.appendChild(modal);
    document.dispatchEvent(escapeKey());
    assert.equal(manager.size, 1, 'modal owns Escape');
    modal.remove();
    document.dispatchEvent(escapeKey());
    assert.equal(manager.size, 0);
});
