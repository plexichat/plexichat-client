// UX-151 regression: the PlexiSum permission-matrix dialog (panels-sharing.js)
// inerted the surrounding workspace before moving focus into the dialog. The
// opener is a sibling of the backdrop, so it was hidden while still focused.
// Focus now enters first and the shared setter is activated afterwards; the
// guarded close path restores inert exactly once on every dismissal.
// Plain stub nodes only -- scalar/attribute assertions, no happy-dom deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

const MARKER = 'data-pcx-selfdialog-inerted';

let activeDoc = null;

function stub(tag) {
    const attrs = Object.create(null);
    const listeners = Object.create(null);
    const node = {
        tag,
        tagName: String(tag).toUpperCase(),
        dataset: Object.create(null),
        parentElement: null,
        children: [],
        className: '',
        textContent: '',
        value: '',
        type: '',
        name: '',
        id: '',
        innerHTML: '',
        checked: false,
        disabled: false,
        hasAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name); },
        getAttribute(name) { return node.hasAttribute(name) ? attrs[name] : null; },
        setAttribute(name, value) { attrs[name] = value == null ? '' : String(value); },
        removeAttribute(name) { delete attrs[name]; },
        appendChild(child) { child.parentElement = node; child.parentNode = node; node.children.push(child); return child; },
        append(...items) { for (const child of items) node.appendChild(child); },
        replaceChildren(...items) { node.children = []; for (const child of items) node.appendChild(child); },
        removeChild(child) {
            const at = node.children.indexOf(child);
            if (at !== -1) node.children.splice(at, 1);
            child.parentElement = null;
            child.parentNode = null;
            return child;
        },
        remove() { if (node.parentElement) node.parentElement.removeChild(node); },
        contains(other) {
            for (let cur = other; cur; cur = cur.parentElement) if (cur === node) return true;
            return false;
        },
        addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
        removeEventListener(type, fn) {
            const bucket = listeners[type];
            if (!bucket) return;
            const at = bucket.indexOf(fn);
            if (at !== -1) bucket.splice(at, 1);
        },
        dispatch(type, event = {}) {
            const ev = { target: node, preventDefault() {}, stopPropagation() {}, ...event };
            for (const fn of [...(listeners[type] || [])]) fn(ev);
            return ev;
        },
        click() { node.dispatch('click'); },
        focus() { if (activeDoc) activeDoc.activeElement = node; },
        closest() { return null; },
        querySelector(selector) { return node.querySelectorAll(selector)[0] || null; },
        querySelectorAll(selector) {
            const found = [];
            const walk = (parent) => {
                for (const child of parent.children) {
                    if (selector.trim() === 'select' && child.tag === 'select') found.push(child);
                    walk(child);
                }
            };
            walk(node);
            return found;
        },
    };
    return node;
}

function makeEnv() {
    const doc = stub('document');
    doc.body = stub('body');
    doc.activeElement = null;
    doc.createElement = (tag) => stub(tag);
    doc.contains = (node) => doc.body.contains(node);
    globalThis.document = doc;
    globalThis.window = {
        location: { origin: 'https://example.test' },
        addEventListener() {},
        removeEventListener() {},
    };
    Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { clipboard: { writeText: async () => {} } },
    });
    globalThis.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
    globalThis.sessionStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
    activeDoc = doc;
    return doc;
}

function findBy(root, predicate) {
    for (const child of root.children) {
        if (predicate(child)) return child;
        const found = findBy(child, predicate);
        if (found) return found;
    }
    return null;
}

const { installSharingPanels } = await import(
    '../../src/js/suite/apps/plexisum/workspace/panels-sharing.js'
);

function openMatrix() {
    const doc = makeEnv();
    const root = doc.createElement('div');
    doc.body.appendChild(root);
    const opener = doc.createElement('button');
    opener.className = 'matrix-opener';
    root.appendChild(opener);
    doc.activeElement = opener;
    opener.focus();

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

    const api = {
        trapFocus: () => () => {},
        setStatus: () => {},
        showConfirm: async () => true,
    };
    installSharingPanels({
        state: { workbookId: '42', grants: [], ranges: [] },
        root,
        api,
    });
    api.openPermissionMatrixPanel();
    const backdrop = root.children.find((child) => child.className === 'plexisum-dialog-backdrop');
    assert.ok(backdrop, 'backdrop attached to workspace root');
    return {
        doc, root, opener, backdrop,
        focusedAtInert: () => focusedAtInert,
        inertRemovals: () => inertRemovals,
    };
}

test('permission matrix focuses inside before inerting, then restores on close', () => {
    const m = openMatrix();
    assert.equal(m.opener.getAttribute(MARKER), '');
    assert.equal(m.opener.getAttribute('inert'), '');
    assert.equal(m.opener.getAttribute('aria-hidden'), 'true');
    assert.equal(m.backdrop.hasAttribute('inert'), false, 'backdrop stays interactive');
    assert.ok(m.focusedAtInert(), 'focus was inside the dialog when inert was applied');
    assert.equal(m.focusedAtInert() === m.opener, false, 'opener was never left focused inside inert content');
    assert.equal(m.backdrop.contains(m.focusedAtInert()), true, 'focus sat inside the dialog at inert time');

    const done = findBy(m.backdrop, (el) => el.tag === 'button' && el.textContent === 'Done');
    assert.ok(done, 'Done action exists');
    done.click();
    assert.equal(m.root.children.includes(m.backdrop), false, 'backdrop detached on close');
    assert.equal(m.opener.hasAttribute(MARKER), false);
    assert.equal(m.opener.hasAttribute('inert'), false);
    assert.equal(m.opener.hasAttribute('aria-hidden'), false);
    assert.equal(m.doc.activeElement === m.opener, true, 'opener refocused');
    assert.equal(m.inertRemovals(), 1, 'inert released exactly once');
});

test('permission matrix restore is idempotent across every close path', () => {
    for (const path of ['done', 'close', 'backdrop']) {
        const m = openMatrix();
        assert.equal(m.opener.hasAttribute('inert'), true, `${path}: inert while open`);
        if (path === 'done') {
            findBy(m.backdrop, (el) => el.tag === 'button' && el.textContent === 'Done').click();
        } else if (path === 'close') {
            findBy(m.backdrop, (el) => el.className.includes('plexisum-dialog-close')).click();
        } else {
            m.backdrop.dispatch('mousedown', { target: m.backdrop });
        }
        assert.equal(m.opener.hasAttribute(MARKER), false, `${path}: marker released`);
        assert.equal(m.opener.hasAttribute('inert'), false, `${path}: inert released`);
        assert.equal(m.opener.hasAttribute('aria-hidden'), false, `${path}: aria-hidden released`);
        assert.equal(m.inertRemovals(), 1, `${path}: inert released exactly once`);
        // Repeated dismissal through the other paths must not double-restore.
        findBy(m.backdrop, (el) => el.className.includes('plexisum-dialog-close')).click();
        m.backdrop.dispatch('mousedown', { target: m.backdrop });
        assert.equal(m.inertRemovals(), 1, `${path}: repeated close stays idempotent`);
    }
});
