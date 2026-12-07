// UX-56 regression: activating a message-search result (Enter or click) must
// move focus to the matched message row BEFORE hiding the search modal.
// Hiding a dialog while one of its result rows owns focus drops focus to
// <body>; the jump must first focus the target so closing the dialog cannot
// strand keyboard/screen-reader users. Plain-object stubs only; assertions
// are identity/scalar/attribute checks -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

const body = { nodeType: 1 };
const documentStub = {
    body,
    activeElement: null,
    getElementById() { return null; },
};
const windowStub = {
    AppState: { currentChannel: { id: 'chan-1' } },
    scrollToMessage() {},
};
globalThis.document = documentStub;
globalThis.window = windowStub;
globalThis.AppState = windowStub.AppState;
globalThis.formatTimestamp = () => '12:00';
windowStub.formatTimestamp = globalThis.formatTimestamp;

await import('../../src/js/modules/messages/message-ui.js');
const { renderSearchResults } = windowStub.MessageUI;

function makeClassList(onAdd) {
    const set = new Set();
    return {
        add(name) { set.add(name); if (onAdd) onAdd(name); },
        remove(name) { set.delete(name); },
        contains(name) { return set.has(name); },
    };
}

function makeHarness() {
    const rows = [];
    const jumped = [];
    const container = {
        innerHTML: '',
        _searchResultsRenderKey: undefined,
        attrs: Object.create(null),
        setAttribute(n, v) { this.attrs[n] = String(v); },
        getAttribute(n) {
            return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null;
        },
        querySelector() { return null; },
        querySelectorAll(sel) { return sel === '.search-result' ? rows : []; },
    };
    const modal = { classList: null };
    modal.classList = makeClassList((name) => {
        // A display:none dialog blurs a focused descendant like a browser does.
        if (name === 'hidden' && rows.indexOf(documentStub.activeElement) !== -1) {
            documentStub.activeElement = body;
        }
    });
    function makeRow(dataset) {
        const attrs = Object.create(null);
        const handlers = Object.create(null);
        return {
            dataset,
            attrs,
            handlers,
            classList: makeClassList(),
            setAttribute(n, v) { attrs[n] = String(v); },
            getAttribute(n) {
                return Object.prototype.hasOwnProperty.call(attrs, n) ? attrs[n] : null;
            },
            addEventListener(t, fn) { (handlers[t] || (handlers[t] = [])).push(fn); },
            focus() { documentStub.activeElement = this; },
            click() { (handlers.click || []).forEach((fn) => fn()); },
            keydown(key) {
                const ev = { key, preventDefault() {}, stopPropagation() {} };
                (handlers.keydown || []).forEach((fn) => fn(ev));
            },
        };
    }
    const target = makeRow({ messageId: 'msg-1' });
    rows.push(makeRow({ messageId: 'msg-1', channelId: 'chan-1' }));
    rows.push(makeRow({ messageId: 'msg-2', channelId: 'chan-1' }));
    documentStub.activeElement = null;
    documentStub.getElementById = (id) => {
        if (id === 'search-results') return container;
        if (id === 'search-modal') return modal;
        return null;
    };
    windowStub.scrollToMessage = (id) => {
        jumped.push(String(id));
        // Mimic markdown.js scrollToMessage(): focus the matched message row.
        if (String(id) === 'msg-1') target.focus();
    };
    renderSearchResults([{
        id: 'msg-1', channel_id: 'chan-1', author_username: 'Author',
        content: 'needle', created_at: 1718452800000,
    }]);
    return { modal, rows, target, jumped };
}

test('click activation focuses the matched message before closing the modal', () => {
    const { modal, rows, target, jumped } = makeHarness();
    rows[0].focus();
    assert.equal(documentStub.activeElement === rows[0], true, 'precondition: result owns focus');
    rows[0].click();
    assert.equal(modal.classList.contains('hidden'), true, 'modal closed');
    assert.equal(jumped.length, 1, 'jump invoked exactly once');
    assert.equal(jumped[0], 'msg-1', 'jumped to the matched message');
    assert.equal(documentStub.activeElement === target, true, 'focus moved to the target message row');
    assert.equal(documentStub.activeElement === body, false, 'focus did not fall to <body>');
});

test('Enter on a result focuses the matched message before closing the modal', () => {
    const { modal, rows, target, jumped } = makeHarness();
    rows[0].focus();
    rows[0].keydown('Enter');
    assert.equal(modal.classList.contains('hidden'), true, 'modal closed');
    assert.equal(jumped[0], 'msg-1', 'Enter jumped to the matched message');
    assert.equal(documentStub.activeElement === target, true, 'focus moved to the target message row');
    assert.equal(documentStub.activeElement === body, false, 'focus did not fall to <body>');
});
