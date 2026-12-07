// UX sweep regression: the PlexiSum Find & replace panel is a labelled
// role="dialog" with a × close button and a focus-on-open path, but unlike its
// sibling local-viewer overlays (export dialog, shortcut help, createDialog /
// import mapping) it had no Escape handler. Keyboard users had to Tab back to
// the × control to dismiss it. Escape must run the SAME close path as ×, be a
// no-op while a modifier is held, and must not swallow other keys.
//
// Plain stubs only: scalar/attribute assertions, no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

function makeEl(tag) {
    const listeners = Object.create(null);
    return {
        tag,
        children: [],
        attrs: Object.create(null),
        removed: false,
        textContent: '',
        innerHTML: '',
        value: '',
        checked: false,
        setAttribute(name, value) { this.attrs[name] = String(value); },
        getAttribute(name) { return this.attrs[name] ?? null; },
        append(...els) { this.children.push(...els); },
        appendChild(el) { this.children.push(el); return el; },
        addEventListener(type, fn) {
            (listeners[type] ||= []).push(fn);
        },
        dispatch(type, event) {
            for (const fn of listeners[type] || []) fn.call(this, event);
        },
        remove() { this.removed = true; },
    };
}

globalThis.document = {
    createElement(tag) { return makeEl(tag); },
    createTextNode(text) { return { nodeType: 3, textContent: String(text) }; },
    getElementById() { return null; },
};

const { renderSearchReplacePanel } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/search-replace.js?ux156'
);

function mount(onClose) {
    return renderSearchReplacePanel({
        sheets: [], options: {}, onClose,
        onFind: () => ({ count: 0 }), onReplace: () => 0,
    });
}

function findByLabel(root, label) {
    if (root.getAttribute?.('aria-label') === label) return root;
    for (const child of root.children || []) {
        const hit = findByLabel(child, label);
        if (hit) return hit;
    }
    return null;
}

function keydown(panel, key, mods = {}) {
    let prevented = 0;
    panel.dispatch('keydown', {
        key,
        ctrlKey: false, altKey: false, metaKey: false, shiftKey: false,
        ...mods,
        preventDefault() { prevented += 1; },
    });
    return prevented;
}

test('Find & replace is a named dialog with an explicit close control', () => {
    const panel = mount(() => {});
    assert.equal(panel.getAttribute('role'), 'dialog');
    assert.equal(panel.getAttribute('aria-label'), 'Find and replace across sheets');
    assert.ok(findByLabel(panel, 'Close find and replace'), '× control is exposed');
    assert.equal(panel.removed, false, 'precondition: panel is open');
});

test('plain Escape closes through the same path as × (remove + onClose once)', () => {
    let closed = 0;
    const panel = mount(() => { closed += 1; });

    assert.equal(keydown(panel, 'Escape'), 1, 'the key is consumed');
    assert.equal(panel.removed, true, 'the panel is removed');
    assert.equal(closed, 1, 'the caller is notified exactly once');
});

test('the × button still drives the shared close path', () => {
    let closed = 0;
    const panel = mount(() => { closed += 1; });
    const close = findByLabel(panel, 'Close find and replace');
    assert.ok(close, 'close control found');

    close.dispatch('click', { target: close });
    assert.equal(panel.removed, true, '× removes the panel');
    assert.equal(closed, 1, '× notifies the caller exactly once');
});

test('modified Escape is ignored and does not swallow the key', () => {
    for (const mods of [
        { ctrlKey: true }, { altKey: true }, { metaKey: true }, { shiftKey: true },
    ]) {
        let closed = 0;
        const panel = mount(() => { closed += 1; });

        assert.equal(keydown(panel, 'Escape', mods), 0, 'modified Escape is not prevented');
        assert.equal(panel.removed, false, 'modified Escape leaves the panel open');
        assert.equal(closed, 0, 'modified Escape does not notify the caller');
    }
});

test('other keys leave the dialog open', () => {
    let closed = 0;
    const panel = mount(() => { closed += 1; });

    assert.equal(keydown(panel, 'Tab'), 0, 'Tab is not consumed');
    assert.equal(keydown(panel, 'EscapeX'), 0, 'a non-Escape key is not consumed');
    assert.equal(panel.removed, false, 'the panel stays open');
    assert.equal(closed, 0, 'the caller is not notified');
});
