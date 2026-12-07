// UX-161 regression: PlexiSum's conflict-resolver dialog is a role="dialog" /
// aria-modal overlay appended to document.body, but on open it left keyboard
// focus on the toolbar control that launched it, while its sibling dialogs
// (the CSV import wizard and the export dialog) move focus into themselves
// once attached. renderConflictResolver now defers focus to its first
// focusable control until the overlay is in the DOM. Plain stubs only;
// scalar/attribute assertions, no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

function makeNode(tag = 'div', doc = null) {
    const node = {
        tagName: String(tag).toUpperCase(),
        attrs: Object.create(null),
        children: [],
        listeners: Object.create(null),
        dataset: Object.create(null),
        className: '',
        focusCalls: 0,
        isConnected: false,
        parentNode: null,
        _text: '',
        _html: '',
        setAttribute(name, value) { this.attrs[name] = String(value); },
        getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(this.attrs, name)
                ? this.attrs[name] : null;
        },
        hasAttribute(name) {
            return Object.prototype.hasOwnProperty.call(this.attrs, name);
        },
        appendChild(child) {
            child.parentNode = this;
            this.children.push(child);
            return child;
        },
        append(...kids) { for (const kid of kids) this.appendChild(kid); },
        addEventListener(type, fn) {
            (this.listeners[type] || (this.listeners[type] = [])).push(fn);
        },
        focus() {
            this.focusCalls += 1;
            if (doc) doc.activeElement = this;
        },
        get textContent() { return this._text; },
        set textContent(value) { this._text = String(value); this.children = []; },
        get innerHTML() { return this._html; },
        set innerHTML(value) {
            this._html = String(value);
            if (String(value) === '') this.children = [];
        },
        querySelectorAll(selector) {
            const want = String(selector).replace(/^\./, '');
            const found = [];
            const walk = (parent) => {
                for (const child of parent.children) {
                    if (String(child.className).split(/\s+/).includes(want)) found.push(child);
                    walk(child);
                }
            };
            walk(this);
            return found;
        },
        querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
    };
    node.classList = {
        contains(name) { return String(node.className).split(/\s+/).includes(name); },
        add(name) {
            if (!this.contains(name)) node.className = `${node.className} ${name}`.trim();
        },
        remove(name) {
            node.className = String(node.className).split(/\s+/)
                .filter((token) => token && token !== name).join(' ');
        },
        toggle(name, force) {
            const on = force === undefined ? !this.contains(name) : Boolean(force);
            if (on) this.add(name); else this.remove(name);
            return on;
        },
    };
    return node;
}

function stubDocument() {
    const doc = {
        activeElement: null,
        createElement(tag) { return makeNode(tag, doc); },
        contains(node) {
            let cur = node;
            while (cur) { if (cur === doc.body) return true; cur = cur.parentNode; }
            return false;
        },
    };
    doc.body = makeNode('body', doc);
    doc.body.isConnected = true;
    return doc;
}

const { renderConflictResolver } = await import(
    '../../src/js/suite/apps/plexisum/workspace-conflict.js'
);

function conflict() {
    return {
        key: '0:0', row: 0, column: 0, address: 'A1',
        local: {}, server: {}, localText: 'mine', serverText: 'theirs',
    };
}

test('conflict resolver is a modal dialog appended by its caller', () => {
    const doc = stubDocument();
    globalThis.document = doc;
    const overlay = renderConflictResolver({ conflicts: [conflict()] });
    assert.equal(overlay.getAttribute('role'), 'dialog');
    assert.equal(overlay.getAttribute('aria-modal'), 'true');
    assert.equal(overlay.getAttribute('aria-label'), 'Resolve conflicting cells');
    doc.body.appendChild(overlay);
    assert.equal(doc.contains(overlay), true, 'overlay is in the document');
});

test('renderConflictResolver focuses its first control after it is in the DOM', async () => {
    const doc = stubDocument();
    globalThis.document = doc;
    const overlay = renderConflictResolver({ conflicts: [conflict()] });
    const firstControl = overlay.querySelector('.psr-all-local');
    assert.ok(firstControl, 'resolver exposes a first focusable control');
    assert.equal(firstControl.focusCalls, 0, 'no focus before the dialog is attached');

    doc.body.appendChild(overlay);
    overlay.isConnected = true;
    assert.equal(firstControl.focusCalls, 0, 'focus is deferred, not synchronous');

    await Promise.resolve(); // flush the deferred focus microtask
    assert.equal(firstControl.focusCalls, 1, 'first control focused once after attach');
    assert.equal(doc.activeElement === firstControl, true, 'focus moved into the dialog');
});

test('detached resolver never steals focus', async () => {
    const doc = stubDocument();
    globalThis.document = doc;
    const overlay = renderConflictResolver({ conflicts: [conflict()] });
    const firstControl = overlay.querySelector('.psr-all-local');
    await Promise.resolve(); // overlay is still detached: isConnected === false
    assert.equal(firstControl.focusCalls, 0, 'no focus while the dialog is detached');
});
