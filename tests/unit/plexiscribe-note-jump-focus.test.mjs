// A11y regression: the "jump to reference" button in the notes panel scrolls
// to the note-reference anchor in the editor. Scrolling alone leaves focus on
// the jump button, so the next Tab continues from the button instead of from
// the anchor the user just navigated to. The anchor must be made
// programmatically focusable and focused without a second scroll.

import test from 'node:test';
import assert from 'node:assert/strict';

const focusCalls = [];
const scrolls = [];
const target = {
    attributes: Object.create(null),
    scrollIntoView(options) { scrolls.push(options); },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    focus(options) {
        focusCalls.push(options);
        // Mimic the DOM: focus() only moves the active element when the target
        // is actually focusable (i.e. it carries a tabindex).
        if (Object.prototype.hasOwnProperty.call(this.attributes, 'tabindex')) {
            globalThis.document.activeElement = this;
        }
    },
};

globalThis.window = {
    matchMedia() { return { matches: false }; },
    getSelection() { return { removeAllRanges() {}, addRange() {} }; },
    addEventListener() {},
};
globalThis.document = {
    activeElement: null,
    addEventListener() {},
    createRange() { return { selectNodeContents() {}, collapse() {} }; },
};

const { createNotesUi } = await import('../../src/js/plexiscribe/notes-ui.js');

const ui = createNotesUi({
    MODAL_ID: 'x',
    state: {},
    $() { return null; },
    emitGranularOps() {},
    pushUndoSnapshot() {},
    persistSnapshot() { return Promise.resolve(); },
    editorRoot() {
        return {
            querySelector() { return target; },
            querySelectorAll() { return []; },
            addEventListener() {},
        };
    },
});

test('jumping to a note reference moves focus to the anchor', () => {
    document.activeElement = null;
    focusCalls.length = 0;
    scrolls.length = 0;
    target.attributes = Object.create(null);

    ui.jumpToReference('n-1');

    assert.equal(scrolls.length, 1, 'the note-reference anchor must be scrolled into view');
    assert.equal(target.attributes.tabindex, '-1', 'the jumped-to anchor must be programmatically focusable');
    assert.equal(document.activeElement === target, true, 'the jumped-to anchor must become the active element');
    assert.deepEqual(focusCalls, [{ preventScroll: true }], 'focus must not trigger a second scroll');
});
