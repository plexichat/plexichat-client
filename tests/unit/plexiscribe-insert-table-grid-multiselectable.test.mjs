import test from 'node:test';
import assert from 'node:assert/strict';

// Plain stubs only: no happy-dom, no DOM deep-diff. Only scalar attribute
// values in the markup string are asserted.
function stubEl() {
    return {
        id: '', className: '', textContent: '', innerHTML: '',
        attrs: Object.create(null), dataset: {}, children: [],
        classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
        setAttribute(name, value) { this.attrs[name] = String(value); },
        getAttribute(name) {
            return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
        },
        hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name); },
        appendChild(child) { this.children.push(child); return child; },
        addEventListener() {},
        querySelectorAll() { return []; },
        querySelector() { return null; },
        focus() {},
    };
}

test('insert-table size grid declares the multi-select interaction it renders', async () => {
    const modal = stubEl();
    const button = stubEl();
    globalThis.document = {
        activeElement: null,
        body: stubEl(),
        documentElement: stubEl(),
        createElement() { return stubEl(); },
        getElementById(id) {
            if (id === 'plexiscribe-dialog-content') return modal;
            if (id === 'plexiscribe-table-insert' || id === 'plexiscribe-dialog-close') return button;
            return null;
        },
        contains() { return false; },
    };

    const { showInsertTable } = await import('../../src/js/plexiscribe/dialogs.js');
    showInsertTable({}, 3, 3);
    const html = modal.innerHTML;

    // The grid selects a whole rectangle (9 cells for 3x3), so assistive tech
    // must be told the widget is multi-selectable, matching the sibling
    // multi-select listbox that already declares aria-multiselectable="true".
    assert.match(html, /class="table-grid" role="grid" aria-multiselectable="true"/);
    assert.equal((html.match(/aria-selected="true"/g) || []).length, 9);
    assert.ok((html.match(/aria-selected="false"/g) || []).length > 0);
});
