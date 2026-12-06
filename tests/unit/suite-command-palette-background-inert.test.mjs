// Regression: the global PlexiSuite command palette is an aria-modal dialog
// with focus management and keyboard dismissal, but it never inerted the page
// behind it, leaving the surrounding workspace reachable by screen readers.
// Plain stub nodes keep this focused test scalar/attribute only: no happy-dom
// Window and therefore no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { inertDialogSiblings, DIALOG_INERT_MARKER } from '../../src/js/ui/dialog-inert.js';

const { createCommandPalette } = await import('../../src/js/suite/shared/command-palette.js');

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
        value: '',
        type: '',
        placeholder: '',
        id: '',
        tabIndex: 0,
        classList: {
            add(...names) { names.forEach((n) => classes.add(n)); },
            remove(...names) { names.forEach((n) => classes.delete(n)); },
            toggle(name, on) { if (on) classes.add(name); else classes.delete(name); },
            contains(name) { return classes.has(name); },
        },
        hasAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name); },
        getAttribute(name) { return node.hasAttribute(name) ? attrs[name] : null; },
        setAttribute(name, value) { attrs[name] = value == null ? '' : String(value); },
        removeAttribute(name) { delete attrs[name]; },
        appendChild(child) { node.children.push(child); child.parentElement = node; return child; },
        append(...items) { items.forEach((child) => node.appendChild(child)); },
        addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
        removeEventListener(type, fn) {
            const list = listeners[type];
            if (!list) return;
            const index = list.indexOf(fn);
            if (index !== -1) list.splice(index, 1);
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
    };
    return node;
}

function mount() {
    const doc = stub('document');
    doc.activeElement = null;
    doc.body = stub('body');
    doc.createElement = (tag) => stub(tag);
    activeDoc = doc;

    const workspace = stub('div'); // page behind, holds the focused opener
    const opener = stub('button');
    workspace.appendChild(opener);
    const root = stub('div'); // the aria-modal palette root
    doc.body.append(workspace, root);
    doc.activeElement = opener;

    // Observers: where focus was at the instant the page became inert, and
    // how many times the shared setter actually released 'inert'.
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

    const palette = createCommandPalette({
        root, doc, commands: [], onRun() {}, onShowShortcuts() {},
    });
    return {
        doc, workspace, opener, root, palette,
        input: root.children[0].children[1],
        focusedAtInert: () => focusedAtInert,
        inertRemovals: () => inertRemovals,
    };
}

test('shared setter marks the page behind the palette and restores it idempotently', () => {
    const parent = stub('body');
    const workspace = stub('div'); // contains the focused opener
    const other = stub('button');
    const root = stub('div');
    parent.children = [workspace, other, root];
    for (const child of parent.children) child.parentElement = parent;

    const restore = inertDialogSiblings(root);
    for (const el of [workspace, other]) {
        assert.equal(el.getAttribute(DIALOG_INERT_MARKER), '');
        assert.equal(el.getAttribute('inert'), '');
        assert.equal(el.getAttribute('aria-hidden'), 'true');
    }
    assert.equal(root.hasAttribute(DIALOG_INERT_MARKER), false);
    assert.equal(root.hasAttribute('inert'), false);

    restore();
    restore();
    for (const el of [workspace, other]) {
        assert.equal(el.hasAttribute(DIALOG_INERT_MARKER), false);
        assert.equal(el.hasAttribute('inert'), false);
        assert.equal(el.hasAttribute('aria-hidden'), false);
    }
});

test('global palette inerts the page behind it and restores it on close', () => {
    const m = mount();
    m.palette.open();
    assert.equal(m.workspace.getAttribute(DIALOG_INERT_MARKER), '');
    assert.equal(m.workspace.getAttribute('inert'), '');
    assert.equal(m.workspace.getAttribute('aria-hidden'), 'true');
    assert.equal(m.root.hasAttribute('inert'), false);

    m.palette.close(true);
    assert.equal(m.workspace.hasAttribute(DIALOG_INERT_MARKER), false);
    assert.equal(m.workspace.hasAttribute('inert'), false);
    assert.equal(m.workspace.hasAttribute('aria-hidden'), false);
    assert.equal(m.doc.activeElement === m.opener, true);
    assert.equal(m.inertRemovals(), 1);
});

test('focus is inside the palette before the page is hidden', () => {
    const m = mount();
    m.palette.open();
    assert.equal(m.doc.activeElement === m.input, true);
    // The opener (inside the now-inert workspace) was never left focused
    // behind aria-hidden content.
    assert.equal(m.focusedAtInert() === m.input, true);
    assert.equal(m.focusedAtInert() === m.opener, false);
    m.palette.close(true);
});

test('every dismissal path releases the background inert state once', () => {
    const paths = [
        ['Escape', (m) => m.input.dispatch('keydown', { key: 'Escape' })],
        ['Tab', (m) => m.input.dispatch('keydown', { key: 'Tab' })],
        ['outside click', (m) => m.doc.dispatch('click', { target: m.workspace })],
        ['toggle', (m) => m.palette.toggle()],
        ['destroy', (m) => m.palette.destroy()],
        ['direct close', (m) => m.palette.close()],
    ];
    for (const [name, dismiss] of paths) {
        const m = mount();
        m.palette.open();
        assert.equal(m.workspace.hasAttribute('inert'), true, `${name}: inert while open`);
        dismiss(m);
        assert.equal(m.palette.isOpen(), false, `${name}: palette closed`);
        assert.equal(m.workspace.hasAttribute('inert'), false, `${name}: inert released`);
        assert.equal(m.workspace.hasAttribute(DIALOG_INERT_MARKER), false, `${name}: marker released`);
        assert.equal(m.workspace.hasAttribute('aria-hidden'), false, `${name}: aria-hidden released`);
        assert.equal(m.inertRemovals(), 1, `${name}: released exactly once`);
        // Repeated dismissal is a no-op; no second release of the page.
        m.palette.close();
        m.palette.close();
        assert.equal(m.inertRemovals(), 1, `${name}: repeated close stays idempotent`);
    }
});

test('palette source routes through the shared background-inert setter', () => {
    const source = fs.readFileSync(
        new URL('../../src/js/suite/shared/command-palette.js', import.meta.url), 'utf8',
    );
    assert.equal(source.includes("import { inertDialogSiblings } from '../../ui/dialog-inert.js';"), true,
        'shared background-inert setter imported');
    const openIndex = source.indexOf('const open =');
    const focusIndex = source.indexOf('input.focus();', openIndex);
    const inertIndex = source.indexOf('inertDialogSiblings(root)', openIndex);
    assert.ok(focusIndex !== -1 && inertIndex !== -1 && focusIndex < inertIndex,
        'focus moves into the dialog before its background is aria-hidden');
    const closeIndex = source.indexOf('const close =');
    const restoreIndex = source.indexOf('restoreInert();', closeIndex);
    assert.ok(restoreIndex > closeIndex, 'inert released on the shared close path');
    assert.ok(source.indexOf('restoreInert = () => {};', closeIndex) > restoreIndex,
        'release handle reset so repeated closes cannot double-restore');
});
