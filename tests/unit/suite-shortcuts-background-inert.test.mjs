// UX-139 regression: the suite keyboard-shortcuts overlay is an aria-modal
// dialog that moves focus in and restores it on close, but never inerted the
// page behind it. Wire the shared setter with focus-before-hide ordering and
// idempotent release on every close path. Plain stubs only: scalar / attribute
// assertions, no happy-dom Window and therefore no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { inertDialogSiblings, DIALOG_INERT_MARKER } from '../../src/js/ui/dialog-inert.js';

const { createShortcutOverlay } = await import('../../src/js/suite/shared/shortcuts.js');

let activeDoc = null;

function stub(tag) {
    const attrs = Object.create(null);
    const classes = new Set();
    const listeners = Object.create(null);
    const node = {
        tag,
        dataset: Object.create(null),
        parentElement: null,
        children: [],
        className: '',
        textContent: '',
        type: '',
        tabIndex: 0,
        hidden: false,
        disabled: false,
        isConnected: true,
        style: Object.create(null),
        classList: {
            add(...names) { names.forEach((n) => classes.add(n)); },
            remove(...names) { names.forEach((n) => classes.delete(n)); },
            contains(name) { return classes.has(name); },
        },
        hasAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name); },
        getAttribute(name) { return node.hasAttribute(name) ? attrs[name] : null; },
        setAttribute(name, value) { attrs[name] = value == null ? '' : String(value); },
        removeAttribute(name) { delete attrs[name]; },
        appendChild(child) { node.children.push(child); child.parentElement = node; return child; },
        append(...items) { items.forEach((c) => node.appendChild(c)); },
        addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
        removeEventListener(type, fn) {
            const list = listeners[type];
            if (!list) return;
            const i = list.indexOf(fn);
            if (i !== -1) list.splice(i, 1);
        },
        dispatch(type, event = {}) {
            const list = (listeners[type] || []).slice();
            const ev = { target: node, preventDefault() {}, ...event };
            list.forEach((fn) => fn(ev));
            return ev;
        },
        focus() { if (activeDoc) activeDoc.activeElement = node; },
        contains(other) {
            for (let cur = other; cur; cur = cur.parentElement) if (cur === node) return true;
            return false;
        },
        closest() { return null; },
        querySelectorAll() { return []; },
        querySelector() { return null; },
    };
    return node;
}

function mount() {
    const doc = stub('document');
    doc.body = stub('body');
    doc.activeElement = null;
    doc.createElement = (tag) => stub(tag);
    doc.contains = (node) => {
        for (let cur = node; cur; cur = cur.parentElement) {
            if (cur === doc || cur === doc.body) return true;
        }
        return false;
    };
    activeDoc = doc;

    const workspace = stub('div');  // page behind, holds the focused opener
    const opener = stub('button');
    workspace.appendChild(opener);
    const root = stub('div');       // the aria-modal overlay root
    doc.body.append(workspace, root);
    doc.activeElement = opener;

    let focusedAtInert = null;
    let inertRemovals = 0;
    const setAttribute = workspace.setAttribute;
    workspace.setAttribute = function (name, value) {
        if (name === 'inert') focusedAtInert = doc.activeElement;
        return setAttribute.call(this, name, value);
    };
    const removeAttribute = workspace.removeAttribute;
    workspace.removeAttribute = function (name) {
        if (name === 'inert') inertRemovals += 1;
        return removeAttribute.call(this, name);
    };

    const overlay = createShortcutOverlay({ root, doc, shortcuts: [] });
    const close = root.children[0].children[0].children[1]; // panel > head > close
    return {
        doc, workspace, opener, root, overlay, close,
        focusedAtInert: () => focusedAtInert,
        inertRemovals: () => inertRemovals,
    };
}

test('suite shortcut overlay inerts its background through the shared setter', () => {
    const m = mount();
    m.overlay.open();
    assert.equal(m.workspace.getAttribute(DIALOG_INERT_MARKER), '');
    assert.equal(m.workspace.getAttribute('inert'), '');
    assert.equal(m.workspace.getAttribute('aria-hidden'), 'true');
    assert.equal(m.root.hasAttribute(DIALOG_INERT_MARKER), false);
    assert.equal(m.root.hasAttribute('inert'), false);
    m.overlay.close();
});

test('focus is inside the overlay before its background becomes inert', () => {
    const m = mount();
    m.overlay.open();
    assert.equal(m.doc.activeElement === m.close, true);
    assert.equal(m.focusedAtInert() === m.close, true);
    assert.equal(m.focusedAtInert() === m.opener, false);
    m.overlay.close();
});

test('every dismissal path releases inert exactly once', () => {
    const paths = [
        ['close button', (m) => m.close.dispatch('click'), true],
        ['backdrop mousedown', (m) => m.root.dispatch('mousedown', { target: m.root }), true],
        ['Escape', (m) => m.root.dispatch('keydown', { key: 'Escape' }), true],
        ['toggle', (m) => m.overlay.toggle(), true],
        ['direct close', (m) => m.overlay.close(), false],
        ['close without focus restore', (m) => m.overlay.close(false), false],
    ];
    for (const [name, dismiss, restoresFocus] of paths) {
        const m = mount();
        m.overlay.open();
        assert.equal(m.workspace.hasAttribute('inert'), true, `${name}: inert while open`);
        dismiss(m);
        assert.equal(m.overlay.isOpen(), false, `${name}: overlay closed`);
        assert.equal(m.workspace.hasAttribute(DIALOG_INERT_MARKER), false, `${name}: marker released`);
        assert.equal(m.workspace.hasAttribute('inert'), false, `${name}: inert released`);
        assert.equal(m.workspace.hasAttribute('aria-hidden'), false, `${name}: aria-hidden released`);
        assert.equal(m.doc.activeElement === (restoresFocus ? m.opener : m.close), true,
            `${name}: focus lands where the path intends`);
        assert.equal(m.inertRemovals(), 1, `${name}: released exactly once`);
        m.overlay.close();
        m.overlay.close();
        assert.equal(m.inertRemovals(), 1, `${name}: repeated close stays idempotent`);
    }
});

test('overlay source wires focus before inert and resets the release handle', () => {
    const source = fs.readFileSync(
        new URL('../../src/js/suite/shared/shortcuts.js', import.meta.url), 'utf8',
    );
    assert.equal(source.includes("import { inertDialogSiblings } from '../../ui/dialog-inert.js';"), true,
        'shared background-inert setter imported');
    const openIndex = source.indexOf('const doOpen =');
    const focusIndex = source.indexOf('close.focus();', openIndex);
    const inertIndex = source.indexOf('inertDialogSiblings(root)', openIndex);
    assert.ok(focusIndex !== -1 && inertIndex !== -1 && focusIndex < inertIndex,
        'focus moves into the dialog before its background is aria-hidden');
    const closeIndex = source.indexOf('const doClose =');
    const restoreIndex = source.indexOf('restoreInert();', closeIndex);
    const resetIndex = source.indexOf('restoreInert = () => {};', closeIndex);
    assert.ok(restoreIndex > closeIndex, 'inert released on the shared close path');
    assert.ok(resetIndex > restoreIndex, 'release handle reset so repeated closes cannot double-restore');
});
