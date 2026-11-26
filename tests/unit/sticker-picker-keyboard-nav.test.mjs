// Regression: the sticker picker rendered each sticker as a bare <div> with no
// role/tabindex and no keyboard handler. Keyboard users could not focus a
// sticker, move a roving tab stop with the arrow keys, or activate one with
// Enter/Space — even though the sibling emoji picker was made navigable.
// Scalar/boolean assertions only: we capture innerHTML strings and drive the
// pure keydown helper with plain fake items — no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal window/document stubs (the import chain touches window at module
// scope). We capture innerHTML strings and listen for a registered keydown.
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

const { StickerPicker, handlePickerGridKeydown, buildStickerIndex } =
    await import('../../src/js/ui/pickers.js');

function renderGrid() {
    StickerPicker.loadingServerStickers = false;
    StickerPicker.serverPacks = [{
        id: 'pack1', name: 'Pack One', stickers: [
            { id: 's0', name: 'Zero', url: 'https://example.com/0.png' },
            { id: 's1', name: 'One', url: 'https://example.com/1.png' },
            { id: 's2', name: 'Two', url: 'https://example.com/2.png' },
        ],
    }];
    StickerPicker.currentPackId = 'pack1';
    StickerPicker._renderPicker();
    return captured['sticker-grid'] || '';
}

test('sticker items are keyboard-focusable with a single roving tab stop', () => {
    const html = renderGrid();
    assert.equal(html.includes('class="sticker-item"'), true, 'sticker items rendered');
    assert.equal(html.includes('role="button"'), true,
        'items expose a button role to assistive tech');
    assert.equal((html.match(/tabindex="0"/g) || []).length === 1, true,
        'exactly one item is the tab stop');
    assert.equal((html.match(/tabindex="-1"/g) || []).length === 2, true,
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

test('arrow/Home/End move roving focus and Enter/Space activate sticker items', () => {
    const items = fakeItems(3);
    items[0].setAttribute('tabindex', '0');

    let r = handlePickerGridKeydown(items, 'ArrowRight');
    assert.equal(r.handled === true && r.activeIndex === 1, true,
        'ArrowRight moves focus to the second item');
    assert.equal(items[1].getAttribute('tabindex') === '0', true,
        'second item becomes the tab stop');
    assert.equal(items[1].getFocusCount() > 0, true, 'second item received focus');

    r = handlePickerGridKeydown(items, 'ArrowLeft');
    assert.equal(r.activeIndex === 0, true, 'ArrowLeft wraps to the first item');
    r = handlePickerGridKeydown(items, 'End');
    assert.equal(r.activeIndex === 2, true, 'End jumps to the last item');
    r = handlePickerGridKeydown(items, 'Home');
    assert.equal(r.activeIndex === 0, true, 'Home jumps to the first item');

    r = handlePickerGridKeydown(items, 'Enter');
    assert.equal(r.activateIndex === 0, true, 'Enter activates the focused item');
    r = handlePickerGridKeydown(items, ' ');
    assert.equal(r.activateIndex === 0, true, 'Space activates the focused item');
});

test('picker wires keydown so Enter selects the focused sticker via the data index', () => {
    const items = fakeItems(2);
    items.forEach((item, i) => { item.dataset = { stickerId: `s${i}` }; });
    let keydown = null;
    StickerPicker.element = {
        addEventListener(type, fn) { if (type === 'keydown') keydown = fn; },
        querySelectorAll() { return items; },
        classList: { add() {}, contains() { return false; } },
    };
    StickerPicker.serverPacks = [{
        id: 'pack1', name: 'Pack One', stickers: [
            { id: 's0', name: 'Zero', url: 'https://example.com/0.png' },
            { id: 's1', name: 'One', url: 'https://example.com/1.png' },
        ],
    }];
    StickerPicker._stickerIndexSource = StickerPicker.serverPacks;
    StickerPicker._stickerIndex = buildStickerIndex(StickerPicker.serverPacks);
    StickerPicker.hide = function () { this.callback = null; };
    const activated = [];
    StickerPicker.callback = (sticker) => activated.push(sticker);

    StickerPicker._setupEventListeners();
    assert.equal(typeof keydown === 'function', true, 'a keydown listener is registered');
    keydown({ key: 'ArrowRight', preventDefault() {} });
    keydown({ key: 'Enter', preventDefault() {} });
    assert.equal(activated.length === 1, true, 'Enter produced exactly one selection');
    assert.equal(activated[0]?.id === 's1', true,
        'the focused sticker (full object) was selected');
});

test('keyboard activation resolves the current data set after a hidden pack swap', () => {
    const items = fakeItems(1);
    items[0].dataset = { stickerId: 'same-id' };
    let keydown = null;
    StickerPicker.element = {
        addEventListener(type, fn) { if (type === 'keydown') keydown = fn; },
        querySelectorAll() { return items; },
        classList: { add() {}, contains() { return false; } },
    };
    StickerPicker.serverPacks = [{
        id: 'pack1', name: 'Old', stickers: [{ id: 'same-id', name: 'OLD', url: 'https://example.com/old.png' }],
    }];
    StickerPicker._stickerIndexSource = StickerPicker.serverPacks;
    StickerPicker._stickerIndex = buildStickerIndex(StickerPicker.serverPacks);
    StickerPicker.hide = function () { this.callback = null; };
    const activated = [];
    StickerPicker.callback = (sticker) => activated.push(sticker);
    StickerPicker._setupEventListeners();

    // Swap packs behind the picker's back (cross-user/account switch that skips
    // a render). The keyboard path must resolve through the guarded index.
    StickerPicker.serverPacks = [{
        id: 'pack2', name: 'New', stickers: [{ id: 'same-id', name: 'NEW', url: 'https://example.com/new.png' }],
    }];
    keydown({ key: 'Enter', preventDefault() {} });
    assert.equal(activated.length === 1, true, 'Enter produced a selection');
    assert.equal(activated[0]?.name === 'NEW', true,
        'keyboard selection uses the current data set, not a stale index');
});
