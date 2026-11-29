/**
 * Keyboard-navigation regression: the command palette's End key must land on
 * the last ENABLED option, mirroring Home and the arrow keys which both skip
 * disabled commands via isSelectable(). The old handler set
 * `activeIndex = visible.length - 1` unconditionally, so when the last ranked
 * command was disabled, aria-selected / aria-activedescendant were parked on an
 * option that Enter refuses to run -- keyboard users were stranded with no way
 * to reach that last valid command via End.
 *
 * Plain DOM stubs + scalar/attribute assertions only: no happy-dom, no DOM
 * deep-diff, no OOM-prone comparison.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

function makeEl(tag) {
    const attrs = new Map();
    const listeners = new Map();
    let text = '';
    const el = {
        nodeType: 1,
        tagName: String(tag).toUpperCase(),
        children: [],
        parentElement: null,
        className: '',
        id: '',
        value: '',
        type: '',
        placeholder: '',
        disabled: false,
        classList: {
            items: new Set(),
            add(...names) { names.forEach((n) => this.items.add(n)); },
            remove(...names) { names.forEach((n) => this.items.delete(n)); },
            toggle(name, force) {
                const on = force === undefined ? !this.items.has(name) : Boolean(force);
                if (on) this.items.add(name); else this.items.delete(name);
                return on;
            },
            contains(name) { return this.items.has(name); },
        },
        setAttribute(name, value) { attrs.set(String(name), String(value)); },
        getAttribute(name) { return attrs.has(String(name)) ? attrs.get(String(name)) : null; },
        removeAttribute(name) { attrs.delete(String(name)); },
        hasAttribute(name) { return attrs.has(String(name)); },
        append(...nodes) {
            nodes.forEach((node) => { node.parentElement = el; el.children.push(node); });
        },
        appendChild(node) { el.append(node); return node; },
        removeChild(node) {
            const i = el.children.indexOf(node);
            if (i >= 0) el.children.splice(i, 1);
            node.parentElement = null;
            return node;
        },
        querySelectorAll(selector) {
            const found = [];
            const walk = (node) => {
                node.children.forEach((child) => {
                    if (matches(child, selector)) found.push(child);
                    walk(child);
                });
            };
            walk(el);
            return found;
        },
        querySelector(selector) { return el.querySelectorAll(selector)[0] || null; },
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
        },
        removeEventListener(type, fn) {
            const fns = listeners.get(type) || [];
            const i = fns.indexOf(fn);
            if (i >= 0) fns.splice(i, 1);
        },
        dispatchEvent(event) {
            (listeners.get(event.type) || []).slice().forEach((fn) => fn(event));
            return true;
        },
        focus() { doc.activeElement = el; },
        contains(node) {
            if (node === el) return true;
            return el.children.some((child) => child.contains && child.contains(node));
        },
        closest() { return null; },
        scrollIntoView() {},
    };
    Object.defineProperty(el, 'textContent', {
        get() { return text; },
        set(value) {
            text = String(value);
            el.children.forEach((child) => { child.parentElement = null; });
            el.children = [];
        },
    });
    return el;
}

function matches(node, selector) {
    if (selector === '.pcx-command-option') return node.className === 'pcx-command-option';
    if (selector === '.pcx-command-group-label') return node.className === 'pcx-command-group-label';
    return false;
}

const doc = {
    createElement: makeEl,
    body: makeEl('body'),
    activeElement: null,
    addEventListener() {},
    removeEventListener() {},
    querySelectorAll() { return []; },
    contains(node) {
        for (let p = node; p; p = p.parentElement) if (p === doc.body) return true;
        return false;
    },
};
globalThis.document = doc;

const { createCommandPalette } = await import('../../src/js/ui/command-palette.js');

function key(search, keyName) {
    search.dispatchEvent({
        type: 'keydown',
        key: keyName,
        preventDefault() {},
        stopPropagation() {},
    });
}

function commands() {
    return [
        { id: 'save', label: 'Save', group: 'File' },
        { id: 'view', label: 'View', group: 'View' },
        // Last ranked command is disabled -- End must skip it.
        { id: 'locked', label: 'Locked', group: 'Tools', disabled: true },
    ];
}

function byLabel(palette, label) {
    return palette.list.querySelectorAll('.pcx-command-option')
        .find((option) => option.children.some((c) => c.className === 'pcx-command-label' && c.textContent === label));
}

test('End lands on the last enabled option when the final command is disabled', async () => {
    const palette = createCommandPalette({ commands: commands() }).open();
    const view = byLabel(palette, 'View');
    const locked = byLabel(palette, 'Locked');

    key(palette.search, 'End');

    assert.equal(view.getAttribute('aria-selected'), 'true',
        'End selects the last enabled command, not the disabled one');
    assert.equal(locked.getAttribute('aria-selected'), 'false',
        'a disabled option must never be announced as selected');
    assert.equal(palette.search.getAttribute('aria-activedescendant'), view.id,
        'aria-activedescendant points at the last enabled option');

    key(palette.search, 'Enter');
    const chosen = await palette.result;
    assert.equal(chosen.id, 'view', 'Enter runs the option End highlighted');
});
