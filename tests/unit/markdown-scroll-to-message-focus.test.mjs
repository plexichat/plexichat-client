// A11y regression: scrollToMessage() is the shared jump target for pinned
// messages, search results, reply jumps and bookmarks. It scrolls the message
// into view and highlights it, but the message row was never made focusable or
// focused. Keyboard and screen-reader users therefore still had focus on the
// jump link after activation, so the next Tab continued from the link instead
// of from the message that was just navigated to.

import test from 'node:test';
import assert from 'node:assert/strict';

const target = {
    attributes: Object.create(null),
    classList: { remove() {}, add() {} },
    get offsetWidth() { return 120; },
    scrollIntoView() {},
    setAttribute(name, value) { this.attributes[name] = String(value); },
    focus() {
        // Mimic the DOM: focus() only moves the active element when the target
        // is actually focusable (i.e. it carries a tabindex).
        if (Object.prototype.hasOwnProperty.call(this.attributes, 'tabindex')) {
            globalThis.document.activeElement = this;
        }
    },
};

globalThis.window = {
    location: { origin: 'https://plexichat.example' },
    matchMedia() { return { matches: false }; },
};
globalThis.document = { querySelector() { return target; }, activeElement: null };

const { scrollToMessage } = await import('../../src/js/ui/markdown.js');

test('activating a message jump moves focus to the target message', () => {
    document.activeElement = null;
    scrollToMessage('m-42');
    assert.equal(document.activeElement === target, true, 'the jumped-to message must become the active element');
    assert.equal(target.attributes.tabindex, '-1', 'the jumped-to message must be programmatically focusable');
});
