// UX/a11y sweep: the PlexiSum Find & replace panel is a focus-managed,
// Escape-dismissible role="dialog" whose sibling local-viewer overlays (export
// dialog, shortcut help, createDialog companion dialogs) all declare
// aria-modal="true". This panel declared the dialog role, an accessible name
// and a × close affordance but omitted aria-modal, leaving assistive tech
// without the modal boundary. Assert scalar/attribute values only — no
// happy-dom DOM deep-diff.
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
        addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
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
    '../../src/js/suite/apps/plexisum/local-viewer/search-replace.js?ux177'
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

test('Find & replace dialog declares aria-modal without losing its name', () => {
    const panel = mount(() => {});
    assert.equal(panel.getAttribute('role'), 'dialog');
    assert.equal(panel.getAttribute('aria-modal'), 'true', 'the dialog must be announced as modal');
    assert.equal(
        panel.getAttribute('aria-label'),
        'Find and replace across sheets',
        'accessible name is preserved',
    );
});

test('the × close affordance and shared close path stay intact', () => {
    let closed = 0;
    const panel = mount(() => { closed += 1; });
    const close = findByLabel(panel, 'Close find and replace');
    assert.ok(close, '× control is still exposed');

    close.dispatch('click', { target: close });
    assert.equal(panel.removed, true, '× still removes the panel');
    assert.equal(closed, 1, '× still notifies the caller exactly once');
});

test('Escape still dismisses the modal dialog through the same close path', () => {
    let closed = 0;
    const panel = mount(() => { closed += 1; });
    let prevented = 0;
    panel.dispatch('keydown', {
        key: 'Escape',
        ctrlKey: false, altKey: false, metaKey: false, shiftKey: false,
        preventDefault() { prevented += 1; },
    });
    assert.equal(prevented, 1, 'Escape is consumed');
    assert.equal(panel.removed, true, 'Escape removes the panel');
    assert.equal(closed, 1, 'Escape notifies the caller exactly once');
});
