/**
 * Keyboard guard for the emoji / sticker pickers (the reaction pickers).
 *
 * `.emoji-picker` is a fixed popover sized against the layout viewport
 * (components/emoji-picker.css: `height: min(350px, calc(100vh - 20px))`) and
 * placed by js/ui/pickers.js. The on-screen keyboard shrinks only the visual
 * viewport: mobile.js measures that overlap, publishes it as
 * --keyboard-height and flags `body.keyboard-visible`, while
 * `window.innerHeight` keeps the layout height. The placement used to clamp
 * against innerHeight, so with the keyboard open the popover could be parked
 * entirely behind it. The shared positionPicker() helper now clamps into
 * `window.visualViewport` when the engine exposes a usable size, and
 * responsive.css caps the panel height to the same box while the keyboard is
 * open.
 *
 * happy-dom only for the placement math (scalar style values, no layout
 * engine) plus direct stylesheet text for the CSS cap.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/app' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
globalThis.cancelAnimationFrame = () => {};

/** Pin the layout viewport and (optionally) the visual viewport for a case. */
function setViewport({ width = 390, height = 640, visual } = {}) {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: visual });
}

setViewport();

document.body.innerHTML =
    '<button id="emoji-trigger-btn" aria-haspopup="dialog" aria-expanded="false" aria-controls="emoji-picker">Emoji</button>' +
    '<button id="sticker-trigger-btn" aria-haspopup="dialog" aria-expanded="false" aria-controls="sticker-picker">Stickers</button>' +
    '<div id="emoji-picker" class="emoji-picker hidden"></div>' +
    '<div id="sticker-picker" class="emoji-picker hidden"></div>';

const { EmojiPicker, StickerPicker, positionPicker } = await import('../../src/js/ui/pickers.js');
EmojiPicker.init();
StickerPicker.init();

const PICKER_WIDTH = 320;
const PICKER_HEIGHT = 350;

/** Height the panel actually renders at: its CSS cap mirrors this box. */
const renderedHeight = (viewportHeight) => Math.min(PICKER_HEIGHT, viewportHeight - 20);

const topOf = (element) => Number.parseFloat(element.style.top);

test('with the keyboard open the picker is clamped above it', () => {
    setViewport({ visual: { width: 390, height: 340 } });
    const element = { style: {} };
    positionPicker(element, 10, 320, PICKER_WIDTH, PICKER_HEIGHT);

    const top = topOf(element);
    const height = renderedHeight(340);
    assert.ok(top >= 10, `top ${top} must respect the 10px gutter`);
    assert.ok(
        top + height <= 340 - 10,
        `picker bottom ${top + height} must stay above the keyboard top (340)`,
    );
});

test('a trigger near the top still keeps the flipped picker above the keyboard', () => {
    setViewport({ visual: { width: 390, height: 340 } });
    const element = { style: {} };
    positionPicker(element, 10, 50, PICKER_WIDTH, PICKER_HEIGHT);

    const top = topOf(element);
    assert.ok(top >= 10);
    assert.ok(top + renderedHeight(340) <= 340 - 10);
});

test('without visualViewport the layout-viewport placement is unchanged', () => {
    setViewport();
    const element = { style: {} };
    positionPicker(element, 10, 320, PICKER_WIDTH, PICKER_HEIGHT);
    // Previous geometry: flip below the trigger, then clamp to innerHeight.
    assert.equal(topOf(element), 640 - PICKER_HEIGHT - 10);
});

test('a visual viewport the height of the layout viewport changes nothing', () => {
    setViewport({ visual: { width: 390, height: 640 } });
    const element = { style: {} };
    positionPicker(element, 10, 320, PICKER_WIDTH, PICKER_HEIGHT);
    assert.equal(topOf(element), 640 - PICKER_HEIGHT - 10);
});

test('the emoji picker show() places the panel inside the visual viewport', () => {
    setViewport({ visual: { width: 390, height: 340 } });
    EmojiPicker.show(10, 320, () => {});

    const panel = document.getElementById('emoji-picker');
    assert.equal(panel.classList.contains('hidden'), false, 'picker opened');
    const top = topOf(panel);
    assert.ok(top >= 10);
    assert.ok(top + renderedHeight(340) <= 340 - 10);
});

test('the sticker picker show() places the panel inside the visual viewport', () => {
    setViewport({ visual: { width: 390, height: 340 } });
    StickerPicker.show(10, 320, () => {});

    const panel = document.getElementById('sticker-picker');
    assert.equal(panel.classList.contains('hidden'), false, 'picker opened');
    const top = topOf(panel);
    assert.ok(top >= 10);
    assert.ok(top + renderedHeight(340) <= 340 - 10);
});

test('both pickers route their placement through the shared clamp', () => {
    const source = fs.readFileSync(
        new URL('../../src/js/ui/pickers.js', import.meta.url),
        'utf8',
    );
    const calls = [
        ...source.matchAll(/positionPicker\(this\.element, x, y, pickerWidth, pickerHeight\)/g),
    ];
    assert.equal(calls.length, 2, 'the emoji and sticker pickers must share the clamp');
    assert.match(source, /view\.visualViewport/, 'the clamp must read the visual viewport');
});

/** Declaration block for an exact selector (comments stripped). */
function blockFor(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return plain.slice(open + 1, close);
}

test('the keyboard-open picker is capped to the space above the keyboard', () => {
    const css = fs.readFileSync(
        new URL('../../src/css/utilities/responsive.css', import.meta.url),
        'utf8',
    );
    const rule = blockFor(css, 'body.mobile-layout.keyboard-visible .emoji-picker');
    assert.match(
        rule,
        /height:\s*min\(350px,\s*calc\(100vh - var\(--keyboard-height,\s*0px\) - 20px\)\)\s*;/,
        'expected the vh fallback cap',
    );
    assert.match(
        rule,
        /height:\s*min\(350px,\s*calc\(100dvh - var\(--keyboard-height,\s*0px\) - 20px\)\)\s*;/,
        'expected the dvh cap',
    );
    assert.doesNotMatch(rule, /!important/, 'the cap should win by specificity, not !important');
});

test('the resting picker cap is untouched', () => {
    const css = fs.readFileSync(
        new URL('../../src/css/components/emoji-picker.css', import.meta.url),
        'utf8',
    );
    assert.match(
        blockFor(css, '.emoji-picker'),
        /height:\s*min\(350px,\s*calc\(100vh - 20px\)\)\s*;/,
        'the keyboard-closed geometry must stay exactly as reviewed',
    );
});
