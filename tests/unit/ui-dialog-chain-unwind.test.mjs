// Regression: dialog.js is the live accessible-dialog service (prompt, confirm,
// command palette, PlexiScribe). Closing a dialog that has other dialogs stacked
// on top left those descendants open and focused, with their opener removed from
// the DOM. Unwind the chain top-down so each dialog restores focus to the element
// that opened IT before the next level closes.
//
// Plain stubs only: no happy-dom tree is created or deep-diffed; every assertion
// is a scalar / identity check.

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
}

class StubDocument extends StubEl {
    constructor() {
        super('#document');
        this.body = new StubEl('BODY');
        this.body.parentNode = this;
        this.activeElement = null;
    }
    createElement(tag) { return new StubEl(tag); }
    // syncInertState() clears its own markers with this selector.
    querySelectorAll(selector) {
        if (selector === '[data-dialog-inerted]') {
            const out = [];
            const walk = (node) => {
                for (const child of node.children) {
                    if (child.hasAttribute('data-dialog-inerted')) out.push(child);
                    walk(child);
                }
            };
            walk(this);
            return out;
        }
        return super.querySelectorAll(selector);
    }
}

globalThis.document = new StubDocument();

const { openDialog, getActiveDialog } = await import('../../src/js/ui/dialog.js');

function makeOpener(label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    document.body.appendChild(button);
    return button;
}

function stackThree() {
    const pageOpener = makeOpener('Open parent');
    pageOpener.focus();
    const parent = openDialog({ title: 'Parent', showCloseButton: false });

    const childOpener = document.createElement('button');
    childOpener.textContent = 'Open child';
    parent.body.appendChild(childOpener);
    childOpener.focus();
    const child = openDialog({ title: 'Child', showCloseButton: false });

    const grandchildOpener = document.createElement('button');
    grandchildOpener.textContent = 'Open grandchild';
    child.body.appendChild(grandchildOpener);
    grandchildOpener.focus();
    const grandchild = openDialog({ title: 'Grandchild', showCloseButton: false });

    return { pageOpener, parent, childOpener, child, grandchildOpener, grandchild };
}

function closeAll() {
    while (getActiveDialog()) getActiveDialog().close(undefined);
}

test('closing a lower dialog unwinds its descendants and restores the page opener', () => {
    const { pageOpener, parent, child, grandchild } = stackThree();
    assert.equal(getActiveDialog() === grandchild, true, 'grandchild is on top');

    // Dismiss the BOTTOM of the stack. Everything above it must unwind.
    parent.close('done');

    assert.equal(parent.isOpen, false);
    assert.equal(child.isOpen, false, 'child dialog closes with its parent');
    assert.equal(grandchild.isOpen, false, 'grandchild dialog closes with its parent');
    assert.equal(getActiveDialog(), null, 'no dialog is left dangling on screen');
    assert.equal(document.activeElement === pageOpener, true,
        'focus returns to the original page opener only after the chain unwinds');
    closeAll();
});

test('unwinding restores focus one level at a time to each dialog\'s own opener', () => {
    const { pageOpener, parent, childOpener, child, grandchildOpener, grandchild } = stackThree();

    grandchild.close();
    assert.equal(document.activeElement === grandchildOpener, true,
        'top close focuses the element that opened the grandchild, not the page opener');
    assert.equal(document.activeElement === pageOpener, false);

    child.close();
    assert.equal(document.activeElement === childOpener, true,
        'next level focuses the element that opened the child');

    parent.close();
    assert.equal(document.activeElement === pageOpener, true,
        'last level focuses the element that opened the parent');
    closeAll();
});
