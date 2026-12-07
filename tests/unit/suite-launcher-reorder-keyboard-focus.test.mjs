import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./extensionless-imports.mjs', import.meta.url));

// Regression: the launcher's Alt+Arrow reorder moved the focused DOM node with
// before()/after(), which detaches and re-inserts it and drops keyboard focus
// to <body>. A second Alt+Arrow press then did nothing, so repeated keyboard
// reordering was unusable even though the first move worked. Sibling lists
// (PlexiScript file tabs, PlexiSum sheet tabs) restore focus to the moved item.
// Plain stubs only: scalar/attribute assertions, no happy-dom DOM deep-diff.

let live;
globalThis.document = {
    createElement() {
        live = {
            className: '',
            textContent: '',
            setAttribute(name, value) { this[name] = String(value); },
            remove() {},
        };
        return live;
    },
};

const { attachDragReorder } = await import('../../src/js/suite/launcher/reorder.js');

function makeList(ids) {
    const state = { ids: [...ids], nodes: new Map(), focused: null, focusCalls: 0 };
    live = null;

    const move = (fromId, toId, placeAfter) => {
        const at = state.ids.indexOf(fromId);
        if (at < 0) return;
        state.ids.splice(at, 1);
        const to = state.ids.indexOf(toId);
        state.ids.splice(placeAfter ? to + 1 : to, 0, fromId);
    };

    for (const id of ids) {
        const attrs = {};
        const listeners = new Map();
        const node = {
            tagName: 'ARTICLE',
            dataset: { itemId: id },
            tabIndex: -1,
            classList: { add() {}, remove() {} },
            hasAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name); },
            setAttribute(name, value) { attrs[name] = String(value); },
            getAttribute(name) { return this.hasAttribute(name) ? attrs[name] : null; },
            removeAttribute(name) { delete attrs[name]; },
            addEventListener(type, fn) { listeners.set(type, fn); },
            removeEventListener(type) { listeners.delete(type); },
            fire(type, event) { listeners.get(type)?.(event); },
            focus() { state.focused = id; state.focusCalls += 1; },
            // target.before(dragged) / target.after(dragged): `other` is the
            // dragged node and this node is the target it lands next to.
            before(other) { move(other.dataset.itemId, id, false); },
            after(other) { move(other.dataset.itemId, id, true); },
        };
        Object.defineProperty(node, 'previousElementSibling', {
            get() {
                const at = state.ids.indexOf(id);
                return at > 0 ? state.nodes.get(state.ids[at - 1]) : null;
            },
        });
        Object.defineProperty(node, 'nextElementSibling', {
            get() {
                const at = state.ids.indexOf(id);
                return at >= 0 && at < state.ids.length - 1 ? state.nodes.get(state.ids[at + 1]) : null;
            },
        });
        state.nodes.set(id, node);
    }

    const container = {
        appendChild() {},
        querySelectorAll(selector) {
            return selector === '[data-item-id]'
                ? state.ids.map((id) => state.nodes.get(id))
                : [];
        },
    };
    return { state, container, node: (id) => state.nodes.get(id) };
}

function key(keyName) {
    return {
        key: keyName,
        altKey: true,
        prevented: false,
        preventDefault() { this.prevented = true; },
    };
}

test('Alt+ArrowUp keeps focus on the moved item and announces the new position', () => {
    const { state, container, node } = makeList(['a', 'b', 'c']);
    const moves = [];
    attachDragReorder(container, {
        itemSelector: '[data-item-id]',
        onReorder: (...args) => moves.push(args),
    });

    const event = key('ArrowUp');
    node('c').fire('keydown', event);

    assert.equal(state.ids.join(','), 'a,c,b', 'the item moved before its previous sibling');
    assert.equal(event.prevented, true, 'the browser arrow default was cancelled');
    assert.equal(state.focused, 'c', 'keyboard focus follows the moved item');
    assert.equal(state.focusCalls, 1, 'focus was restored exactly once');
    assert.equal(live?.textContent, 'Moved c before b', 'the polite region announces the new position');
    assert.equal(moves.length, 1, 'the existing move callback ran once');
});

test('a second Alt+Arrow press keeps working because focus stayed on the moved item', () => {
    const { state, container, node } = makeList(['a', 'b', 'c']);
    attachDragReorder(container, { itemSelector: '[data-item-id]' });

    node('c').fire('keydown', key('ArrowUp'));
    node('c').fire('keydown', key('ArrowDown'));

    assert.equal(state.ids.join(','), 'a,b,c', 'the item moved back down');
    assert.equal(state.focused, 'c', 'focus is still on the same item');
    assert.equal(state.focusCalls, 2, 'each keyboard move restored focus');
    assert.equal(live?.textContent, 'Moved c after b', 'the latest position is announced');
});

test('a boundary no-op does not move focus or announce anything', () => {
    const { state, container, node } = makeList(['a', 'b', 'c']);
    attachDragReorder(container, { itemSelector: '[data-item-id]' });

    node('a').fire('keydown', key('ArrowUp'));

    assert.equal(state.ids.join(','), 'a,b,c', 'the first item stays first');
    assert.equal(state.focusCalls, 0, 'no focus write on a no-op');
    assert.equal(live?.textContent, '', 'no stale announcement is written');
});
