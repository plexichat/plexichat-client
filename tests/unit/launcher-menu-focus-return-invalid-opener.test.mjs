// UX-140 regression: the launcher card-menu keyboard helper restored focus
// with a bare `previous.focus()` -- no validity check and no fallback. If the
// opener was detached or hidden while the menu was open, keyboard focus fell
// to <body>. The close path now reuses the shared focus-return helper: the
// opener is focused only while still connected/visible, otherwise a
// deterministic still-visible control (the menu trigger) receives focus.
// Plain stubs only; scalar/attribute assertions, no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

const { makeMenuKeyboardOperable } = await import(
    '../../src/js/suite/launcher/keyboard-menu.js'
);

function target(opts = {}) {
    return {
        _listeners: {},
        focusCalls: 0,
        isConnected: opts.detached !== true,
        disabled: opts.disabled === true,
        style: { display: opts.displayNone ? 'none' : '' },
        tabIndex: 0,
        label: opts.label || '',
        hidden: false,
        _attrs: Object.assign({}, opts.attrs),
        addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); },
        removeEventListener(type, fn) {
            const list = this._listeners[type];
            if (!list) return;
            const i = list.indexOf(fn);
            if (i !== -1) list.splice(i, 1);
        },
        dispatch(type, event) { (this._listeners[type] || []).slice().forEach((fn) => fn(event)); },
        focus() { this.focusCalls += 1; globalThis.document.activeElement = this; },
        hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this._attrs, name); },
        getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(this._attrs, name) ? this._attrs[name] : null;
        },
        setAttribute(name, value) { this._attrs[name] = String(value); },
        closest() { return null; },
        contains(node) { return node === this || Boolean(this._children && this._children.includes(node)); },
        querySelectorAll() { return this._children || []; },
        click() {},
    };
}

function makeDoc(activeElement) {
    return {
        activeElement,
        body: { nodeName: 'BODY', querySelectorAll: () => [], focus() {} },
        documentElement: { nodeName: 'HTML' },
        contains(node) {
            if (!node) return false;
            if (node === this.body || node === this.documentElement) return true;
            return node.isConnected !== false;
        },
    };
}

function setup(opts = {}) {
    const opener = target(Object.assign({ label: 'opener' }, opts.opener));
    globalThis.document = makeDoc(opener);
    const trigger = target({ label: 'Menu trigger' });
    const items = [target({ label: 'Preview' }), target({ label: 'Delete' })];
    const menu = target();
    menu._children = items;
    for (const item of items) item.setAttribute('role', 'menuitem');
    const cleanup = makeMenuKeyboardOperable({ menu, trigger });
    // Keyboard open path: focus starts on the opener; Enter opens the menu and
    // moves focus to the first item.
    trigger.dispatch('keydown', { key: 'Enter', preventDefault() {} });
    return { opener, trigger, menu, items, cleanup };
}

function pressEscape(menu) {
    menu.dispatch('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} });
}

test('a valid opener still receives focus on Escape', () => {
    const { opener, trigger, menu } = setup();
    assert.equal(opener.focusCalls, 0, 'opener is not focused while the menu is open');
    pressEscape(menu);
    assert.equal(menu.hidden, true, 'menu closed');
    assert.equal(opener.focusCalls, 1, 'the live opener is focused exactly once');
    assert.equal(trigger.focusCalls, 0, 'fallback is unused when the opener is valid');
});

test('a detached opener is skipped and the still-connected trigger is focused', () => {
    const { opener, trigger, menu } = setup({ opener: { detached: true } });
    pressEscape(menu);
    assert.equal(opener.focusCalls, 0, 'the detached opener is never focused');
    assert.equal(trigger.focusCalls, 1, 'the visible trigger gets focus');
});

test('hidden, inert, aria-hidden, disabled and display:none openers all fall back', () => {
    const cases = [
        ['hidden', { attrs: { hidden: '' } }],
        ['inert', { attrs: { inert: '' } }],
        ['aria-hidden', { attrs: { 'aria-hidden': 'true' } }],
        ['disabled', { disabled: true }],
        ['display:none', { displayNone: true }],
    ];
    for (const [label, openerOpts] of cases) {
        const { opener, trigger, menu } = setup({ opener: openerOpts });
        pressEscape(menu);
        assert.equal(opener.focusCalls, 0, `${label} opener is not focused`);
        assert.equal(trigger.focusCalls, 1, `${label} opener hands focus to the trigger`);
    }
});

test('restore is idempotent: repeated close never double-focuses the fallback', () => {
    const { opener, trigger, menu } = setup({ opener: { detached: true } });
    pressEscape(menu);
    pressEscape(menu);
    assert.equal(opener.focusCalls, 0, 'detached opener stays unfocused');
    assert.equal(trigger.focusCalls, 1, 'fallback focused exactly once across repeated closes');
});
