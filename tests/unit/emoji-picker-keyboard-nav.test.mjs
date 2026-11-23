// Regression: the emoji picker rendered each emoji as a bare <div> with no
// tabindex and no keyboard handler, so keyboard users could not focus an emoji
// with the arrow keys, move the roving tab stop, or activate one with
// Enter/Space. These assertions are deliberately scalar/boolean: they inspect
// the captured HTML string and drive a pure keydown helper with plain fake
// items — no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal window/document stubs (the import chain touches window at module
// scope). No happy-dom: we only capture innerHTML strings and listen for a
// registered keydown handler.
globalThis.window = { CSS: undefined };
const captured = {};
globalThis.document = {
    getElementById(id) {
        return {
            set innerHTML(v) { captured[id] = v; },
            get innerHTML() { return captured[id] || ''; },
            setAttribute() {},
            addEventListener() {},
            querySelectorAll() { return []; },
        };
    },
    addEventListener() {},
};

const { EmojiPicker, handlePickerGridKeydown, clearPickerHtmlCache } =
    await import('../../src/js/ui/pickers.js');

function renderGrid() {
    clearPickerHtmlCache();
    EmojiPicker.serverEmojis = [];
    EmojiPicker.currentCategory = 'Smileys';
    EmojiPicker._renderPicker();
    return captured['emoji-grid'] || '';
}

test('emoji grid items are keyboard-focusable with one roving tab stop', () => {
    const html = renderGrid();
    assert.equal(html.includes('class="emoji-item"'), true, 'emoji items rendered');
    assert.equal(html.includes('role="button"'), true, 'items expose a button role');
    assert.equal((html.match(/tabindex="0"/g) || []).length === 1, true,
        'exactly one item is the tab stop');
    assert.equal(html.includes('tabindex="-1"'), true,
        'the other items are taken out of the tab order');
});

function fakeItems(n) {
    return Array.from({ length: n }, () => {
        let tab = '-1';
        let focused = 0;
        return {
            getAttribute(name) { return name === 'tabindex' ? tab : null; },
            setAttribute(name, value) { if (name === 'tabindex') tab = value; },
            focus() { focused += 1; },
            getFocusCount() { return focused; },
        };
    });
}

test('arrow/Home/End keys move roving focus and Enter/Space activate', () => {
    const items = fakeItems(3);
    items[0].setAttribute('tabindex', '0');

    let r = handlePickerGridKeydown(items, 'ArrowRight');
    assert.equal(r.handled === true, true, 'ArrowRight handled');
    assert.equal(r.activeIndex === 1, true, 'focus moved to the second item');
    assert.equal(items[1].getAttribute('tabindex') === '0', true, 'second item is now the tab stop');
    assert.equal(items[0].getAttribute('tabindex') === '-1', true, 'first item left the tab order');
    assert.equal(items[1].getFocusCount() > 0, true, 'second item received focus');

    r = handlePickerGridKeydown(items, 'ArrowLeft');
    assert.equal(r.activeIndex === 0, true, 'ArrowLeft wraps back to the first item');

    r = handlePickerGridKeydown(items, 'End');
    assert.equal(r.activeIndex === 2, true, 'End jumps to the last item');
    r = handlePickerGridKeydown(items, 'Home');
    assert.equal(r.activeIndex === 0, true, 'Home jumps to the first item');

    r = handlePickerGridKeydown(items, 'Enter');
    assert.equal(r.activateIndex === 0, true, 'Enter activates the focused item');
    r = handlePickerGridKeydown(items, ' ');
    assert.equal(r.activateIndex === 0, true, 'Space also activates the focused item');

    const ignored = handlePickerGridKeydown(items, 'Tab');
    assert.equal(ignored.handled === false, true, 'unrelated keys are left alone');
});

test('the picker wires the keydown handler to the emoji selection callback', () => {
    const items = fakeItems(2);
    items.forEach((item, i) => { item.dataset = { emoji: `e${i}` }; });
    let keydown = null;
    EmojiPicker.element = {
        addEventListener(type, fn) { if (type === 'keydown') keydown = fn; },
        querySelectorAll() { return items; },
        classList: { add() {}, contains() { return false; } },
    };
    EmojiPicker.hide = function () { this.callback = null; };

    const activated = [];
    EmojiPicker.callback = (emoji) => activated.push(emoji);
    EmojiPicker._setupEventListeners();

    assert.equal(typeof keydown === 'function', true, 'a keydown listener is registered');
    keydown({ key: 'ArrowRight', preventDefault() {} });
    keydown({ key: 'Enter', preventDefault() {} });
    assert.equal(activated.length === 1, true, 'Enter produced exactly one selection');
    assert.equal(activated[0] === 'e1', true, 'the focused emoji was selected');
});
