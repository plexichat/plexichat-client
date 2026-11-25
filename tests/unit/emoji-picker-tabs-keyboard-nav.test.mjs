// Regression: the emoji/sticker category tabs were rendered as click-only
// <div role=tab>s - no tabindex and no key handler - and opening a picker left
// focus on the trigger (the picker lives at the end of <body>), so keyboard and
// screen-reader users could not switch categories or even reach the grid.
// Assertions are deliberately scalar/boolean: captured HTML strings and plain
// fake items drive the pure helper, with no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = { CSS: undefined };
const captured = {};
globalThis.document = {
    activeElement: null,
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

const { EmojiPicker, StickerPicker, handlePickerGridKeydown, clearPickerHtmlCache } =
    await import('../../src/js/ui/pickers.js');

function fakeTabs(n) {
    return Array.from({ length: n }, (_, i) => {
        let tab = i === 0 ? '0' : '-1';
        let focused = 0;
        return {
            dataset: {},
            getAttribute(name) { return name === 'tabindex' ? tab : null; },
            setAttribute(name, value) { if (name === 'tabindex') tab = value; },
            focus() { focused += 1; },
            getFocusCount() { return focused; },
        };
    });
}

test('emoji and sticker tabs expose one roving tab stop each', () => {
    clearPickerHtmlCache();
    EmojiPicker.serverEmojis = [];
    EmojiPicker.currentCategory = 'Smileys';
    EmojiPicker._renderTabs();
    const emojiHtml = captured['emoji-category-tabs'] || '';
    assert.equal((emojiHtml.match(/tabindex="0"/g) || []).length === 1, true,
        'exactly one emoji category tab is the tab stop');
    assert.equal((emojiHtml.match(/tabindex="-1"/g) || []).length > 0, true,
        'the other emoji tabs are out of the tab order');
    assert.equal(emojiHtml.includes('tabindex="0" aria-selected="true"'), true,
        'the emoji tab stop is the selected category');

    StickerPicker.loadingServerStickers = false;
    StickerPicker.serverPacks = [
        { id: 'p1', name: 'Faces', stickers: [] },
        { id: 'p2', name: 'Animals', stickers: [] },
    ];
    StickerPicker.currentPackId = 'p1';
    StickerPicker._renderTabs();
    const stickerHtml = captured['sticker-pack-tabs'] || '';
    assert.equal((stickerHtml.match(/tabindex="0"/g) || []).length === 1, true,
        'exactly one sticker pack tab is the tab stop');
    assert.equal(stickerHtml.includes('tabindex="0" aria-selected="true"'), true,
        'the sticker tab stop is the selected pack');
});

test('the shared picker keydown helper drives tab focus and activation', () => {
    const tabs = fakeTabs(3);
    let r = handlePickerGridKeydown(tabs, 'ArrowRight');
    assert.equal(r.activeIndex === 1, true, 'ArrowRight moves to the next tab');
    assert.equal(tabs[1].getAttribute('tabindex') === '0', true, 'new tab is the tab stop');
    assert.equal(tabs[0].getAttribute('tabindex') === '-1', true, 'old tab leaves the tab order');
    assert.equal(tabs[1].getFocusCount() > 0, true, 'focus moved to the new tab');

    r = handlePickerGridKeydown(tabs, 'End');
    assert.equal(r.activeIndex === 2, true, 'End jumps to the last tab');
    r = handlePickerGridKeydown(tabs, 'Home');
    assert.equal(r.activeIndex === 0, true, 'Home jumps back to the first tab');
    r = handlePickerGridKeydown(tabs, 'Enter');
    assert.equal(r.activateIndex === 0, true, 'Enter activates the focused tab');
    r = handlePickerGridKeydown(tabs, ' ');
    assert.equal(r.activateIndex === 0, true, 'Space activates the focused tab');
});

function tabEvent(key, tab) {
    return {
        key,
        target: { closest(sel) { return sel === '.emoji-tab' ? tab : null; } },
        preventDefault() { this.prevented = true; },
    };
}

test('ArrowRight on an emoji tab switches category and keeps focus inside the picker', (t) => {
    const tabs = fakeTabs(2);
    tabs[1].dataset.category = 'Gestures';
    let keydown = null;
    let tabRenders = 0;
    let gridRenders = 0;
    let focusRestores = 0;
    const original = {
        renderTabs: EmojiPicker._renderTabs,
        renderPicker: EmojiPicker._renderPicker,
        focusActiveTab: EmojiPicker._focusActiveTab,
    };
    t.after(() => {
        EmojiPicker._renderTabs = original.renderTabs;
        EmojiPicker._renderPicker = original.renderPicker;
        EmojiPicker._focusActiveTab = original.focusActiveTab;
    });
    EmojiPicker._renderTabs = () => { tabRenders += 1; };
    EmojiPicker._renderPicker = () => { gridRenders += 1; };
    EmojiPicker._focusActiveTab = () => { focusRestores += 1; };
    EmojiPicker.element = {
        addEventListener(type, fn) { if (type === 'keydown') keydown = fn; },
        querySelectorAll(sel) { return sel === '.emoji-tab' ? tabs : []; },
        classList: { add() {}, contains() { return false; } },
    };
    EmojiPicker.currentCategory = 'Smileys';
    EmojiPicker._setupEventListeners();

    const event = tabEvent('ArrowRight', tabs[0]);
    keydown(event);
    assert.equal(event.prevented === true, true, 'arrow key was consumed');
    assert.equal(EmojiPicker.currentCategory === 'Gestures', true, 'category switched');
    assert.equal(tabRenders === 1 && gridRenders === 1, true, 'tabs and grid were re-rendered');
    assert.equal(focusRestores === 1, true, 'focus was restored into the rebuilt picker');
    assert.equal(tabs[1].getFocusCount() > 0, true, 'the new tab received focus');
});

test('Escape dismisses the picker and returns focus to its opener', (t) => {
    let keydown = null;
    let hidden = false;
    let focused = 0;
    EmojiPicker.element = {
        addEventListener(type, fn) { if (type === 'keydown') keydown = fn; },
        querySelectorAll() { return []; },
        classList: { add() { hidden = true; }, contains() { return hidden; } },
    };
    EmojiPicker._returnFocus = { isConnected: true, focus() { focused += 1; } };
    const originalHide = EmojiPicker.hide;
    t.after(() => { EmojiPicker.hide = originalHide; });
    EmojiPicker._setupEventListeners();

    const event = { key: 'Escape', preventDefault() { this.prevented = true; } };
    keydown(event);
    assert.equal(event.prevented === true, true, 'Escape was consumed');
    assert.equal(hidden === true, true, 'the picker was hidden');
    assert.equal(focused === 1, true, 'focus returned to the opener');
    assert.equal(EmojiPicker._returnFocus === null, true, 'opener reference was released');
});

test('opening the picker moves focus onto the active tab', (t) => {
    const realRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = (fn) => fn();
    t.after(() => { globalThis.requestAnimationFrame = realRaf; });
    let visible = false;
    let focused = 0;
    const tabStop = { focus() { focused += 1; } };
    EmojiPicker.element = {
        style: {},
        addEventListener() {},
        contains() { return false; },
        querySelector(sel) { return sel === '.emoji-tab[tabindex="0"]' ? tabStop : null; },
        classList: {
            remove() { visible = true; },
            add() { visible = false; },
            contains() { return !visible; },
        },
    };
    document.activeElement = { focus() {} };
    EmojiPicker.serverEmojis = [];
    EmojiPicker.currentCategory = 'Smileys';
    EmojiPicker.show(100, 400, () => {});
    assert.equal(visible === true, true, 'the picker was unhidden');
    assert.equal(focused === 1, true, 'the active tab received focus on open');
});

test('ArrowRight on a sticker pack tab switches packs', (t) => {
    const tabs = fakeTabs(2);
    tabs[1].dataset.packId = 'p2';
    let keydown = null;
    let renders = 0;
    const original = { render: StickerPicker._render, focusActiveTab: StickerPicker._focusActiveTab };
    t.after(() => {
        StickerPicker._render = original.render;
        StickerPicker._focusActiveTab = original.focusActiveTab;
    });
    StickerPicker._render = () => { renders += 1; };
    StickerPicker._focusActiveTab = () => {};
    StickerPicker.element = {
        addEventListener(type, fn) { if (type === 'keydown') keydown = fn; },
        querySelectorAll(sel) { return sel === '.emoji-tab' ? tabs : []; },
        classList: { add() {}, contains() { return false; } },
    };
    StickerPicker.currentPackId = 'p1';
    StickerPicker._setupEventListeners();

    keydown(tabEvent('ArrowRight', tabs[0]));
    assert.equal(StickerPicker.currentPackId === 'p2', true, 'pack switched to the focused tab');
    assert.equal(renders === 1, true, 'the sticker grid was re-rendered');
    assert.equal(tabs[1].getFocusCount() > 0, true, 'the new pack tab received focus');
});
