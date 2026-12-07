// Accessibility regression (WCAG 4.1.3 Status Messages): the shared state
// view's polite live region was rewritten on every legal self-transition.
// Identical repaints made assistive tech re-announce the same stale status.
// This test uses a tiny DOM stub and scalar assertions only -- no happy-dom
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStateView } from '../../src/js/ui/state-machine-view.js';

function makeNode(tag) {
    const node = {
        tagName: tag,
        children: [],
        parentNode: null,
        attrs: {},
        dataset: {},
        className: '',
        writes: 0,
        _text: '',
        setAttribute(key, value) { this.attrs[key] = String(value); },
        getAttribute(key) { return Object.hasOwn(this.attrs, key) ? this.attrs[key] : null; },
        classList: { add() {}, remove() {}, toggle() {} },
        appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
        append(...nodes) { nodes.forEach((n) => this.appendChild(n)); },
        removeChild(child) {
            this.children = this.children.filter((c) => c !== child);
            child.parentNode = null;
            return child;
        },
        addEventListener() {},
    };
    Object.defineProperty(node, 'textContent', {
        get() { return this._text; },
        set(value) { this._text = String(value); this.writes += 1; },
    });
    return node;
}

const doc = {
    createElement: (tag) => makeNode(tag),
    createTextNode: (text) => {
        const n = makeNode('#text');
        n._text = String(text);
        return n;
    },
};

test('state-view live region keeps role/aria-live/aria-atomic', () => {
    const view = createStateView({ doc, initialState: 'content' });
    const a = view.announcer;
    assert.equal(a.getAttribute('role'), 'status');
    assert.equal(a.getAttribute('aria-live'), 'polite');
    assert.equal(a.getAttribute('aria-atomic'), 'true');
    view.destroy();
});

test('identical content self-transition does not rewrite the live region', () => {
    const view = createStateView({ doc, initialState: 'content' });
    const a = view.announcer;
    view.send('SUCCESS', { content: 'first' });
    assert.equal(a.textContent, 'Content loaded.');
    const writes = a.writes;
    assert.equal(writes, 1);
    view.send('SUCCESS', { content: 'second' });
    view.send('SUCCESS', { content: 'third' });
    assert.equal(a.writes, writes, 'identical repaint must not re-announce');
    assert.equal(a.textContent, 'Content loaded.');
    view.destroy();
});

test('a genuinely different custom announcement still updates the region', () => {
    const view = createStateView({ doc, initialState: 'content' });
    const a = view.announcer;
    view.send('SUCCESS', { content: 'first' });
    const writes = a.writes;
    view.send('SUCCESS', { content: 'second', announcement: '3 results' });
    assert.equal(a.textContent, '3 results');
    assert.equal(a.writes, writes + 1);
    view.destroy();
});

test('empty self-transition does not re-announce the no-content status', () => {
    const view = createStateView({ doc, initialState: 'empty' });
    const a = view.announcer;
    view.send('EMPTY', { message: 'No matches' });
    assert.equal(a.textContent, 'No content available.');
    const writes = a.writes;
    assert.equal(writes, 1);
    view.send('EMPTY', { message: 'No matches again' });
    assert.equal(a.writes, writes, 'empty self-transition must not re-announce');
    view.destroy();
});
