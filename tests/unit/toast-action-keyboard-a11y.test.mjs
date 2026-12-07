/**
 * UX-53 regression: action toasts (Retry / Undo / View) must be usable from
 * the keyboard. The action is a real, focusable <button> with an explicit
 * accessible name, and the shared capture-phase Escape/dismiss handler must
 * not consume a keydown that originated on the action button -- dismissing
 * there removes the focused node and strands keyboard focus.
 *
 * Plain object stubs + scalar/attribute assertions only. No happy-dom, no
 * DOM deep-diff, no real timers (all toast durations are 0).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

function attrBag() {
    const map = Object.create(null);
    return {
        setAttribute(k, v) { map[k] = String(v); },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
        hasAttribute(k) { return Object.prototype.hasOwnProperty.call(map, k); },
        removeAttribute(k) { delete map[k]; },
    };
}

function stubNode(tag) {
    const listeners = Object.create(null);
    const node = {
        tagName: String(tag).toUpperCase(),
        className: '',
        textContent: '',
        style: {},
        children: [],
        parentNode: null,
        ownerDocument: null,
        listeners,
        get isConnected() { return this.parentNode !== null; },
    };
    Object.assign(node, attrBag());
    Object.defineProperty(node, 'classList', {
        get() {
            const self = this;
            return {
                contains(name) { return String(self.className).split(/\s+/).includes(name); },
                add() {},
                remove() {},
            };
        },
    });
    node.appendChild = (child) => {
        child.parentNode = node;
        child.ownerDocument = node.ownerDocument || globalThis.document;
        node.children.push(child);
        return child;
    };
    node.removeChild = (child) => {
        const i = node.children.indexOf(child);
        if (i >= 0) node.children.splice(i, 1);
        child.parentNode = null;
        return child;
    };
    node.addEventListener = (type, fn) => { (listeners[type] ||= []).push(fn); };
    node.removeEventListener = (type, fn) => {
        const arr = listeners[type];
        if (arr) {
            const i = arr.indexOf(fn);
            if (i >= 0) arr.splice(i, 1);
        }
    };
    node.dispatch = (type, event) => {
        event.currentTarget = node;
        for (const fn of (listeners[type] || []).slice()) fn(event);
    };
    return node;
}

const documentListeners = Object.create(null);
const container = stubNode('div');
globalThis.document = {
    body: stubNode('body'),
    getElementById(id) { return id === 'toast-container' ? container : null; },
    createElement(tag) { const n = stubNode(tag); n.ownerDocument = globalThis.document; return n; },
    addEventListener(type, fn) { (documentListeners[type] ||= []).push(fn); },
    querySelectorAll() { return []; },
};

const { createToastManager } = await import('../../src/js/ui/toast-manager.js');

function keyEvent(key, target) {
    return {
        key,
        target,
        currentTarget: null,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
    };
}

/** Capture-phase document handler first, then the focused target's handler. */
function dispatchKeydown(event) {
    for (const fn of (documentListeners.keydown || []).slice()) {
        event.currentTarget = globalThis.document;
        fn(event);
    }
    if (!event.propagationStopped && event.target && typeof event.target.dispatch === 'function') {
        event.target.dispatch('keydown', event);
    }
    return event;
}

function actionButton(handle) {
    const button = handle.element.children.find((c) => c.className === 'pcx-toast-action');
    assert.ok(button, 'action toast rendered a .pcx-toast-action button');
    return button;
}

test('action toast exposes a real, named, focusable button', () => {
    const manager = createToastManager({ defaultDuration: 0 });
    const fired = [];
    const handle = manager.show({
        message: 'Upload failed',
        actionLabel: 'Retry',
        onAction: (id) => fired.push(id),
    });
    const button = actionButton(handle);
    assert.equal(button.tagName, 'BUTTON', 'native button semantics');
    assert.equal(button.type, 'button', 'not a submit/reset control');
    assert.equal(button.textContent, 'Retry', 'visible label is the action');
    assert.equal(button.getAttribute('aria-label'), 'Retry', 'explicit accessible name');
    assert.equal(button.hasAttribute('disabled'), false, 'not removed from the tab order');
    assert.equal(button.getAttribute('tabindex'), null, 'native tab order is preserved');

    const clicks = button.listeners.click || [];
    assert.equal(clicks.length, 1, 'click/Enter/Space share one activation path');
    clicks[0]();
    assert.deepEqual(fired, [handle.id], 'action still receives the toast id');
    assert.equal(manager.size, 0, 'action dismisses its toast');
    manager.destroy();
});

test('Escape on the action button does not swallow its keydown or its focus', () => {
    const manager = createToastManager({ defaultDuration: 0 });
    const handle = manager.show({ message: 'Message deleted', actionLabel: 'Undo', onAction() {} });
    const button = actionButton(handle);
    let seen = null;
    button.addEventListener('keydown', (event) => { seen = event; });

    const event = dispatchKeydown(keyEvent('Escape', button));
    assert.equal(seen, event, 'the action button still receives its keydown');
    assert.equal(event.defaultPrevented, false, 'dismiss did not preventDefault the action keydown');
    assert.equal(event.propagationStopped, false, 'dismiss did not stop the action keydown');
    assert.equal(button.isConnected, true, 'the focused action button was not removed');
    assert.equal(manager.size, 1, 'Escape on the action did not dismiss the toast');
    manager.destroy();
});

test('Escape away from an action still dismisses the newest toast', () => {
    const manager = createToastManager({ defaultDuration: 0 });
    const plain = manager.show({ message: 'Saved' });
    const action = manager.show({ message: 'Copied', actionLabel: 'View', onAction() {} });
    const event = dispatchKeydown(keyEvent('Escape', globalThis.document));
    assert.equal(event.defaultPrevented, false, 'dismiss never prevents the keydown');
    assert.equal(manager.size, 1, 'newest toast dismissed');
    assert.equal(manager.dismiss(plain.id), true, 'older toast survives');
    assert.equal(manager.dismiss(action.id), false, 'action toast is already gone');
    manager.destroy();
});
