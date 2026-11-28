/**
 * Accessibility regression (WCAG 4.1.2 Name, Role, Value): the UI command
 * palette renders results grouped, but aligned aria-selected /
 * aria-activedescendant with DOM order instead of the ranked result order that
 * arrow keys and Enter use. When groups interleaved in the ranked list, the
 * announced option was not the one Enter ran. The fix keeps an index-aligned
 * option array so the announced option is always the active ranked command.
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
    return false; // dialog focusable / inert selectors are irrelevant here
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
        { id: 'a', label: 'Zulu', group: 'G1', keywords: ['z'] },
        { id: 'b', label: 'Zebra', group: 'G2' },
        { id: 'c', label: 'Zulu Two', group: 'G1', keywords: ['z'] },
    ];
}

function labelOf(option) {
    return option.children.find((c) => c.className === 'pcx-command-label').textContent;
}

function optionsOf(palette) {
    return palette.list.querySelectorAll('.pcx-command-option');
}

test('palette exposes combobox/listbox semantics with grouped options', () => {
    const palette = createCommandPalette({ commands: commands() }).open();
    try {
        assert.equal(palette.search.getAttribute('role'), 'combobox');
        assert.equal(palette.search.getAttribute('aria-expanded'), 'true');
        assert.equal(palette.search.getAttribute('aria-controls'), palette.list.id);
        assert.equal(palette.list.getAttribute('role'), 'listbox');
        const options = optionsOf(palette);
        assert.equal(options.length, 3);
        options.forEach((option) => {
            assert.equal(option.getAttribute('role'), 'option');
            assert.ok(['true', 'false'].includes(option.getAttribute('aria-selected')));
        });
    } finally {
        palette.close();
    }
});

test('aria-selected and aria-activedescendant track the ranked active option across groups', async () => {
    const palette = createCommandPalette({ commands: commands() }).open();
    const byLabel = new Map();
    optionsOf(palette).forEach((option) => byLabel.set(labelOf(option), option));

    // Grouped rendering puts G1's two options before G2's in DOM order,
    // while the ranked (visible) order stays a, b, c.
    assert.deepEqual(optionsOf(palette).map(labelOf), ['Zulu', 'Zulu Two', 'Zebra']);

    // ArrowDown moves the ranked active index from 0 to 1 -> command "b".
    key(palette.search, 'ArrowDown');
    assert.equal(
        palette.search.getAttribute('aria-activedescendant'), byLabel.get('Zebra').id,
        'the announced option is the ranked active command, not the DOM-order option',
    );
    assert.equal(byLabel.get('Zebra').getAttribute('aria-selected'), 'true');
    assert.equal(byLabel.get('Zulu Two').getAttribute('aria-selected'), 'false');
    assert.equal(byLabel.get('Zulu').getAttribute('aria-selected'), 'false');

    key(palette.search, 'Enter');
    const chosen = await palette.result;
    assert.equal(chosen.id, 'b', 'Enter runs the option that was announced as active');
});
