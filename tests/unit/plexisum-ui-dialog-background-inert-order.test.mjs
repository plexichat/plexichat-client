// UX-130 regression: PlexiSum's shared modal helper marked the page behind its
// aria-modal, focus-trapped dialog inert before moving focus into the dialog,
// leaving the still-focused opener inside inert + aria-hidden content.
// Plain stub nodes keep this focused test scalar/attribute only: no happy-dom
// Window and therefore no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DIALOG_INERT_MARKER } from '../../src/js/ui/dialog-inert.js';

const { createDialog } = await import('../../src/js/suite/apps/plexisum/local-viewer/ui-dialog.js');

let activeDoc = null;

function stub(tag) {
    const attrs = Object.create(null);
    const listeners = Object.create(null);
    const node = {
        tag,
        dataset: Object.create(null),
        parentElement: null,
        children: [],
        className: '',
        textContent: '',
        hidden: false,
        disabled: false,
        style: Object.create(null),
        hasAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name); },
        getAttribute(name) { return node.hasAttribute(name) ? attrs[name] : null; },
        setAttribute(name, value) { attrs[name] = value == null ? '' : String(value); },
        removeAttribute(name) { delete attrs[name]; },
        appendChild(child) { node.children.push(child); child.parentElement = node; return child; },
        append(...items) { items.forEach((child) => node.appendChild(child)); },
        remove() {
            if (!node.parentElement) return;
            const i = node.parentElement.children.indexOf(node);
            if (i !== -1) node.parentElement.children.splice(i, 1);
            node.parentElement = null;
        },
        addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
        removeEventListener(type, fn) {
            const list = listeners[type];
            if (!list) return;
            const i = list.indexOf(fn);
            if (i !== -1) list.splice(i, 1);
        },
        dispatch(type, event = {}) {
            const list = (listeners[type] || []).slice();
            const ev = { target: node, preventDefault() {}, stopPropagation() {}, ...event };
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
        querySelector(selector) {
            if (selector !== '[data-autofocus]') return null;
            const walk = (parent) => {
                for (const child of parent.children) {
                    if (child.dataset && child.dataset.autofocus === 'true') return child;
                    const found = walk(child);
                    if (found) return found;
                }
                return null;
            };
            return walk(node);
        },
    };
    return node;
}

function mount() {
    const doc = stub('document');
    doc.body = stub('body');
    doc.activeElement = null;
    doc.createElement = (tag) => stub(tag);
    activeDoc = doc;

    const workspace = stub('div'); // page behind, holds the focused opener
    const opener = stub('button');
    workspace.appendChild(opener);
    doc.body.appendChild(workspace);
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
    return {
        doc, workspace, opener,
        focusedAtInert: () => focusedAtInert,
        inertRemovals: () => inertRemovals,
    };
}

test('focus enters the dialog before its background is marked inert', () => {
    const m = mount();
    const dialog = createDialog({ title: 'Ordering', doc: m.doc });
    const button = dialog.addButton('Close', { autofocus: true });

    dialog.open();

    assert.equal(m.workspace.getAttribute(DIALOG_INERT_MARKER), '');
    assert.equal(m.workspace.getAttribute('inert'), '');
    assert.equal(m.workspace.getAttribute('aria-hidden'), 'true');
    assert.equal(dialog.panel.hasAttribute(DIALOG_INERT_MARKER), false);
    assert.equal(m.doc.activeElement === button, true);
    assert.equal(m.focusedAtInert() === button, true, 'focus was inside the dialog when inert was applied');
    assert.equal(m.focusedAtInert() === m.opener, false, 'opener was never left focused inside inert content');

    dialog.close();
});

test('direct close, Escape and repeated close each restore inert once', () => {
    const paths = [
        ['direct close', false],
        ['Escape', true],
    ];
    for (const [name, wireEscape] of paths) {
        const m = mount();
        let dialog;
        dialog = createDialog({
            title: name,
            doc: m.doc,
            onEscape: wireEscape ? () => dialog.close() : undefined,
        });
        dialog.addButton('Close', { autofocus: true });
        dialog.open();
        assert.equal(m.workspace.hasAttribute('inert'), true, `${name}: inert while open`);

        if (wireEscape) m.doc.dispatch('keydown', { key: 'Escape' });
        else dialog.close();

        assert.equal(m.doc.body.children.includes(dialog.overlay), false, `${name}: overlay detached`);
        assert.equal(m.workspace.hasAttribute(DIALOG_INERT_MARKER), false, `${name}: marker released`);
        assert.equal(m.workspace.hasAttribute('inert'), false, `${name}: inert released`);
        assert.equal(m.workspace.hasAttribute('aria-hidden'), false, `${name}: aria-hidden released`);
        assert.equal(m.doc.activeElement === m.opener, true, `${name}: opener refocused`);
        assert.equal(m.inertRemovals(), 1, `${name}: released exactly once`);

        dialog.close();
        dialog.close();
        assert.equal(m.inertRemovals(), 1, `${name}: repeated close stays idempotent`);
    }
});

test('helper source wires focus before inert and resets restore on close', () => {
    const source = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexisum/local-viewer/ui-dialog.js', import.meta.url),
        'utf8',
    );
    const openIndex = source.indexOf('function open()');
    const focusIndex = source.indexOf('focusFirst();', openIndex);
    const inertIndex = source.indexOf('inertDialogSiblings(overlay)', openIndex);
    assert.ok(focusIndex !== -1 && inertIndex !== -1 && focusIndex < inertIndex,
        'focus moves into the dialog before its siblings become inert');
    const closeIndex = source.indexOf('function close()');
    const restoreIndex = source.indexOf('restoreInert();', closeIndex);
    const resetIndex = source.indexOf('restoreInert = () => {};', closeIndex);
    assert.ok(restoreIndex > closeIndex, 'inert released on the close path');
    assert.ok(resetIndex > restoreIndex, 'restore handle reset so repeated close cannot double-restore');
});
