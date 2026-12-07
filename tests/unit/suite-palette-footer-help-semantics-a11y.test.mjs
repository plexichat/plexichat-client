/**
 * Accessibility regression (WCAG 1.3.1): the PlexiSuite command palette footer
 * rendered its keyboard help as one painted string
 * ("↑↓ navigate · Enter run"), so assistive tech announced a run-on line with
 * no pairing between each key and the action it performs. The help is now a
 * named description list of key/action pairs.
 *
 * Plain DOM stubs + scalar/attribute assertions only: no happy-dom, no DOM
 * deep-diff, no OOM-prone comparison.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCommandPalette } from '../../src/js/suite/shared/command-palette.js';

function makeEl(tag) {
    const attrs = new Map();
    return {
        tagName: String(tag).toUpperCase(),
        className: '',
        textContent: '',
        children: [],
        classList: {
            items: new Set(),
            add(...names) { names.forEach((n) => this.items.add(n)); },
            remove(...names) { names.forEach((n) => this.items.delete(n)); },
            contains(name) { return this.items.has(name); },
        },
        setAttribute(name, value) { attrs.set(name, String(value)); },
        getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
        removeAttribute(name) { attrs.delete(name); },
        append(...nodes) { this.children.push(...nodes); },
        appendChild(node) { this.children.push(node); return node; },
        addEventListener() {},
        focus() {},
        contains() { return false; },
        closest() { return null; },
    };
}

function buildFooter() {
    const doc = { createElement: makeEl, addEventListener() {}, activeElement: null };
    const root = makeEl('div');
    createCommandPalette({ root, doc, commands: () => [] });
    // root children: inputWrap, list, footer
    return root.children[2];
}

test('command palette footer help is a named description list, not bare text', () => {
    const footer = buildFooter();
    assert.equal(footer.tagName, 'DIV');
    assert.equal(footer.children.length, 3, 'footer keeps the count, help and shortcuts trigger');
    const help = footer.children[1];
    assert.equal(help.tagName, 'DL', 'keyboard help uses a semantic description list');
    assert.equal(help.getAttribute('aria-label'), 'Command palette keyboard shortcuts',
        'the help list has an accessible name');
    assert.equal(help.children.length, 4, 'two dt/dd pairs');
});

test('each palette footer key is paired with its action via kbd/dt/dd', () => {
    const help = buildFooter().children[1];
    const pairs = [['↑↓', 'navigate'], ['Enter', 'run']];
    pairs.forEach(([keys, action], index) => {
        const dt = help.children[index * 2];
        const dd = help.children[index * 2 + 1];
        assert.equal(dt.tagName, 'DT');
        assert.equal(dt.children.length, 1);
        assert.equal(dt.children[0].tagName, 'KBD', 'the key is marked up as a keyboard key');
        assert.equal(dt.children[0].textContent, keys);
        assert.equal(dd.tagName, 'DD');
        assert.equal(dd.textContent, action);
    });
});
