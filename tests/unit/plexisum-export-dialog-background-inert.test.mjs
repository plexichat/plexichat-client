// UX-135 regression: the PlexiSum export dialog is a role=dialog, aria-modal,
// focus-managed overlay that never invoked the shared inertDialogSiblings
// setter, so the page behind it stayed keyboard- and screen-reader-reachable.
// Plain stub nodes keep this focused test scalar/attribute only -- no happy-dom
// Window, therefore no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DIALOG_INERT_MARKER } from '../../src/js/ui/dialog-inert.js';

let activeDoc = null;

function matches(node, selector) {
    if (selector === '[data-autofocus]') return Boolean(node.dataset && node.dataset.autofocus === 'true');
    if (selector === '[role="dialog"]') return node.getAttribute('role') === 'dialog';
    const m = /^input\[name="([^"]+)"\]\[value="([^"]+)"\]$/.exec(selector);
    return Boolean(m) && node.tag === 'input' && node.name === m[1] && node.value === m[2];
}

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
        tabIndex: 0,
        type: '',
        name: '',
        value: '',
        checked: false,
        disabled: false,
        hasAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name); },
        getAttribute(name) { return node.hasAttribute(name) ? attrs[name] : null; },
        setAttribute(name, value) { attrs[name] = value == null ? '' : String(value); },
        removeAttribute(name) { delete attrs[name]; },
        appendChild(child) { node.children.push(child); child.parentElement = node; return child; },
        append(...items) { items.forEach((c) => node.appendChild(c)); },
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
            const ev = { target: node, preventDefault() {}, stopPropagation() {}, ...event };
            (listeners[type] || []).slice().forEach((fn) => fn(ev));
            return ev;
        },
        click() { node.dispatch('click'); },
        focus() { if (activeDoc) activeDoc.activeElement = node; },
        contains(other) {
            for (let cur = other; cur; cur = cur.parentElement) if (cur === node) return true;
            return false;
        },
        closest() { return null; },
        querySelector(selector) {
            const walk = (parent) => {
                for (const child of parent.children) {
                    if (matches(child, selector)) return child;
                    const found = walk(child);
                    if (found) return found;
                }
                return null;
            };
            return walk(node);
        },
        querySelectorAll() { return []; },
    };
    return node;
}

function mount() {
    const doc = stub('document');
    doc.body = stub('body');
    doc.activeElement = null;
    doc.createElement = (tag) => stub(tag);
    activeDoc = doc;

    const opener = stub('button');
    doc.body.appendChild(opener);
    doc.activeElement = opener;

    let focusedAtInert = null;
    let inertRemovals = 0;
    const setAttribute = opener.setAttribute;
    opener.setAttribute = function (name, value) {
        if (name === 'inert') focusedAtInert = doc.activeElement;
        return setAttribute.call(this, name, value);
    };
    const removeAttribute = opener.removeAttribute;
    opener.removeAttribute = function (name) {
        if (name === 'inert') inertRemovals += 1;
        return removeAttribute.call(this, name);
    };
    return { doc, opener, focusedAtInert: () => focusedAtInert, inertRemovals: () => inertRemovals };
}

const { renderExportDialog } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/export-dialog.js'
);

async function openDialog(m) {
    const overlay = renderExportDialog({ doc: m.doc, title: 'Q3 report' });
    m.doc.body.appendChild(overlay);
    await Promise.resolve(); // deferred activation runs after the append
    const panel = overlay.querySelector('[role="dialog"]');
    const autofocus = panel.querySelector('[data-autofocus]');
    return { overlay, panel, autofocus };
}

function button(panel, text) {
    const walk = (parent) => {
        for (const child of parent.children) {
            if (child.tag === 'button' && child.textContent === text) return child;
            const found = walk(child);
            if (found) return found;
        }
        return null;
    };
    return walk(panel);
}

test('export dialog focuses inside before marking its background inert', async () => {
    const m = mount();
    const { panel, autofocus } = await openDialog(m);

    assert.equal(panel.getAttribute('aria-modal'), 'true');
    assert.equal(m.opener.getAttribute(DIALOG_INERT_MARKER), '');
    assert.equal(m.opener.getAttribute('inert'), '');
    assert.equal(m.opener.getAttribute('aria-hidden'), 'true');
    assert.equal(panel.hasAttribute(DIALOG_INERT_MARKER), false);
    assert.equal(panel.hasAttribute('inert'), false);
    assert.equal(m.doc.activeElement === autofocus, true, 'focus moved into the dialog');
    assert.equal(m.focusedAtInert() === autofocus, true, 'focus was inside the dialog when inert was applied');
    assert.equal(m.focusedAtInert() === m.opener, false, 'opener was never left focused inside inert content');

    button(panel, 'Cancel').click();
});

test('cancel, export and Escape release inert once and stay idempotent', async () => {
    for (const path of ['cancel', 'export', 'escape']) {
        const m = mount();
        const { overlay, panel } = await openDialog(m);
        assert.equal(m.opener.hasAttribute('inert'), true, `${path}: inert while open`);

        if (path === 'cancel') button(panel, 'Cancel').click();
        else if (path === 'export') button(panel, 'Export').click();
        else overlay.dispatch('keydown', { key: 'Escape' });

        assert.equal(m.doc.body.children.includes(overlay), false, `${path}: overlay detached`);
        assert.equal(m.opener.hasAttribute(DIALOG_INERT_MARKER), false, `${path}: marker released`);
        assert.equal(m.opener.hasAttribute('inert'), false, `${path}: inert released`);
        assert.equal(m.opener.hasAttribute('aria-hidden'), false, `${path}: aria-hidden released`);
        assert.equal(m.doc.activeElement === m.opener, true, `${path}: opener refocused`);
        assert.equal(m.inertRemovals(), 1, `${path}: inert released exactly once`);

        button(panel, 'Cancel').click();
        overlay.dispatch('keydown', { key: 'Escape' });
        assert.equal(m.inertRemovals(), 1, `${path}: repeated close stays idempotent`);
    }
});
