// Regression: a confirmation / sub-dialog opened from an existing modal used to
// let Escape bubble to the host modal's document-level handler. One key press
// closed BOTH layers and dropped focus back to the page opener instead of the
// button that invoked the nested dialog. An accessible dialog now consumes
// Escape when it closes, so only the topmost layer reacts.
//
// Plain stubs only: no happy-dom tree is created or deep-diffed, and every
// assertion is scalar / identity based.

import test from 'node:test';
import assert from 'node:assert/strict';

const FOCUSABLE_TAGS = new Set(['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA']);

class StubEl {
    constructor(tag) {
        this.tagName = String(tag).toUpperCase();
        this.attributes = new Map();
        this.children = [];
        this.parentNode = null;
        this.dataset = {};
        this.style = { setProperty() {} };
        this.disabled = false;
        this._text = '';
        this._listeners = { capture: [], bubble: [] };
        const classes = new Set();
        this.classList = {
            add: (c) => classes.add(c),
            remove: (c) => classes.delete(c),
            contains: (c) => classes.has(c),
        };
    }

    set textContent(value) { this._text = String(value); }
    get textContent() { return this._text; }

    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
    hasAttribute(name) { return this.attributes.has(name); }
    removeAttribute(name) { this.attributes.delete(name); }

    appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        return child;
    }
    append(...nodes) { nodes.forEach((n) => this.appendChild(n)); }
    removeChild(child) {
        const i = this.children.indexOf(child);
        if (i !== -1) this.children.splice(i, 1);
        child.parentNode = null;
        return child;
    }

    contains(el) {
        let node = el;
        while (node) {
            if (node === this) return true;
            node = node.parentNode;
        }
        return false;
    }

    closest(selector) {
        let node = this;
        while (node) {
            if (selector === '[hidden]' && node.hasAttribute('hidden')) return node;
            if (selector === '[inert]' && node.hasAttribute('inert')) return node;
            if (selector === '[aria-hidden="true"]' && node.getAttribute('aria-hidden') === 'true') return node;
            node = node.parentNode;
        }
        return null;
    }

    // dialog.js only queries with the shared FOCUSABLE_SELECTOR.
    querySelectorAll() {
        const out = [];
        const walk = (node) => {
            for (const child of node.children) {
                if (FOCUSABLE_TAGS.has(child.tagName)) {
                    const hiddenType = child.tagName === 'INPUT' && child.getAttribute('type') === 'hidden';
                    const noTabIndex = child.getAttribute('tabindex') !== '-1';
                    if (!child.disabled && !hiddenType && noTabIndex) out.push(child);
                }
                walk(child);
            }
        };
        walk(this);
        return out;
    }

    focus() { document.activeElement = this; }

    addEventListener(type, fn, capture) {
        const list = capture === true || (capture && capture.capture) ? 'capture' : 'bubble';
        this._listeners[list].push({ type, fn });
    }
    removeEventListener(type, fn, capture) {
        const list = capture === true || (capture && capture.capture) ? 'capture' : 'bubble';
        this._listeners[list] = this._listeners[list].filter((l) => !(l.type === type && l.fn === fn));
    }

    dispatchEvent(event) {
        event.target = event.target || this;
        const path = [];
        let node = this;
        while (node) {
            path.unshift(node);
            node = node.parentNode;
        }
        for (const current of path) {
            for (const listener of [...current._listeners.capture]) {
                if (event._stopped) break;
                if (listener.type === event.type) listener.fn(event);
            }
            if (event._stopped) break;
        }
        if (!event._stopped) {
            for (let i = path.length - 1; i >= 0; i -= 1) {
                const current = path[i];
                for (const listener of [...current._listeners.bubble]) {
                    if (event._stopped) break;
                    if (listener.type === event.type) listener.fn(event);
                }
                if (event._stopped) break;
            }
        }
        return !event.defaultPrevented;
    }
}

class StubDocument extends StubEl {
    constructor() {
        super('#document');
        this.body = new StubEl('BODY');
        this.body.parentNode = this;
        this.documentElement = new StubEl('HTML');
        this.documentElement.parentNode = this;
        this.activeElement = null;
    }
    createElement(tag) { return new StubEl(tag); }
    getElementById(id) {
        let found = null;
        const walk = (node) => {
            for (const child of node.children) {
                if (child.getAttribute('id') === id || child.id === id) { found = child; return; }
                walk(child);
            }
        };
        walk(this);
        return found;
    }
}

globalThis.document = new StubDocument();

const { openDialog, closeActiveDialog } = await import('../../src/js/ui/dialog.js');

function keydown(key) {
    return {
        type: 'keydown',
        key,
        defaultPrevented: false,
        _stopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this._stopped = true; },
        stopImmediatePropagation() { this._stopped = true; },
    };
}

function hostModalWithInvoker() {
    const host = document.createElement('div');
    host.id = 'host-modal';
    host.setAttribute('role', 'dialog');
    const invoker = document.createElement('button');
    invoker.type = 'button';
    invoker.textContent = 'Delete';
    host.appendChild(invoker);
    document.body.appendChild(host);
    invoker.focus();
    return { host, invoker };
}

test('Escape closes only the nested dialog and returns focus to its invoker', () => {
    const { host, invoker } = hostModalWithInvoker();

    // Stand-in for the shared modal stack's document-level Escape handler.
    let outerEscapeCount = 0;
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            outerEscapeCount += 1;
            host.classList.add('hidden');
        }
    }, false);

    const dialog = openDialog({ title: 'Confirm delete' });
    assert.equal(dialog.isOpen, true);
    assert.equal(document.activeElement === dialog.closeButton, true);

    document.activeElement.dispatchEvent(keydown('Escape'));

    assert.equal(dialog.isOpen, false, 'the topmost dialog closes');
    assert.equal(outerEscapeCount, 0, 'the host modal handler is not reached');
    assert.equal(host.classList.contains('hidden'), false, 'the host modal stays open');
    assert.equal(document.activeElement === invoker, true, 'focus returns to the nested dialog invoker');

    closeActiveDialog(undefined);
    host.parentNode.removeChild(host);
});

test('a dialog that refuses Escape still consumes it so the outer handler stays put', () => {
    const { host } = hostModalWithInvoker();
    let outerEscapeCount = 0;
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') outerEscapeCount += 1;
    }, false);

    let escapes = 0;
    const dialog = openDialog({
        title: 'Cannot dismiss',
        closeOnEscape: false,
        onEscape: () => { escapes += 1; },
    });
    const event = keydown('Escape');
    document.activeElement.dispatchEvent(event);

    assert.equal(dialog.isOpen, true, 'non-dismissible dialog stays open');
    assert.equal(escapes, 1, 'the dialog can still handle the key itself');
    assert.equal(outerEscapeCount, 0, 'the outer handler is not reached');
    assert.equal(event.defaultPrevented, true);

    closeActiveDialog(undefined);
    host.parentNode.removeChild(host);
});
