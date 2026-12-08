// UX regression: closing the suite `?` keyboard-shortcuts overlay could still
// strand focus on <body>. resolveShortcutFocusTarget() validated the opener
// with attribute and inline-style checks only, so an opener hidden through a
// CSS ancestor looked focusable. That is the settings-menu path: its
// "Keyboard shortcuts" item opens the overlay and the menu is then closed with
// the `hidden` class, leaving the remembered opener inside a display:none
// subtree. focus() on it is a silent no-op and the overlay's own close button
// is hidden by then, so the browser dropped focus to <body>. The resolver now
// also asks the platform whether the node is rendered. Assertions stay
// scalar/identity only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import { resolveShortcutFocusTarget } from '../../src/js/suite/shared/shortcuts.js';

function control(opts = {}) {
    const node = {
        id: opts.id || 'ctrl',
        focusCalls: 0,
        isConnected: opts.detached !== true,
        disabled: opts.disabled === true,
        style: { display: opts.displayNone ? 'none' : '' },
        focus() { this.focusCalls += 1; },
        hasAttribute(name) {
            if (name === 'inert') return opts.inert === true;
            if (name === 'hidden') return opts.hidden === true;
            return false;
        },
        getAttribute(name) {
            return name === 'aria-hidden' && opts.ariaHidden ? 'true' : null;
        },
        closest() { return null; },
    };
    if (typeof opts.checkVisibility === 'function') node.checkVisibility = opts.checkVisibility;
    if (typeof opts.getClientRects === 'function') node.getClientRects = opts.getClientRects;
    return node;
}

function docStub(opener, bodyNodes = []) {
    return {
        activeElement: opener,
        body: { nodeName: 'BODY', querySelectorAll: () => bodyNodes },
        documentElement: { nodeName: 'HTML' },
        contains(node) {
            return node === this.activeElement || node === this.body || bodyNodes.includes(node);
        },
    };
}

test('a rendered opener is still preferred over the fallback', () => {
    const opener = control({ id: 'opener', checkVisibility: () => true });
    const fallback = control({ id: 'fallback', checkVisibility: () => true });
    const target = resolveShortcutFocusTarget(opener, docStub(opener, [fallback]), null);
    assert.equal(target.id, 'opener');
});

test('an opener hidden through a CSS ancestor falls back to a rendered control', () => {
    // The settings menu item: no hidden/inert/aria-hidden attribute of its
    // own, but its menu ancestor is display:none.
    const opener = control({ id: 'menu-item', checkVisibility: () => false });
    const fallback = control({ id: 'settings-button', checkVisibility: () => true });
    const target = resolveShortcutFocusTarget(opener, docStub(opener, [opener, fallback]), null);
    assert.equal(target.id, 'settings-button');
});

test('getClientRects is consulted when checkVisibility is unavailable', () => {
    const opener = control({ id: 'opener', getClientRects: () => [] });
    const fallback = control({ id: 'fallback', getClientRects: () => [{}] });
    const target = resolveShortcutFocusTarget(opener, docStub(opener, [opener, fallback]), null);
    assert.equal(target.id, 'fallback');
});

test('stubs without a visibility API keep the attribute-only behaviour', () => {
    const opener = control({ id: 'opener' });
    const target = resolveShortcutFocusTarget(opener, docStub(opener, []), null);
    assert.equal(target.id, 'opener');
});

test('happy-dom: a menu item inside a display:none menu is not restored', () => {
    const window = new Window();
    const doc = window.document;
    const menu = doc.createElement('div');
    menu.style.display = 'none';
    const menuItem = doc.createElement('button');
    menu.appendChild(menuItem);
    const fallback = doc.createElement('button');
    doc.body.append(menu, fallback);

    const target = resolveShortcutFocusTarget(menuItem, doc, null);
    assert.equal(target === fallback, true,
        'hidden opener must hand focus to the first rendered body control');
});
