/**
 * Keyboard focus ring for the message hover-toolbar buttons.
 *
 * The toolbar (Add Reaction / Reply / Edit / Delete, rendered as
 * `.icon-btn` buttons inside `.message-actions` by message-renderer.js)
 * had no component-level `:focus-visible` rule, so keyboard focus fell
 * back to the global reset outline: 2px wide at a 2px offset, reaching
 * 4px beyond the button. The toolbar packs the buttons at a 2px gap
 * with only 4px of padding, so that ring cannot be drawn whole: the
 * next button begins 2px away and paints over the focused button's
 * entire right arm (the outline band spans 2-4px out, exactly where
 * the sibling starts), and the top/bottom arms just touch the toolbar
 * border. The fix draws the same 2px --ring marker as an inset shadow
 * inside the button (the emoji-tab / emoji-item treatment for the
 * same clipped geometry), plus `outline: none` at component
 * specificity; the global forced-colors `:focus-visible` rule
 * (!important, CanvasText) still wins once box-shadows are stripped.
 *
 * Audit note (pinned below): the neighbouring reaction surfaces were
 * checked and fit the 4px reach - reaction chips sit in a 4px gap
 * (the outline band ends exactly at the neighbour's edge) and sticker
 * tiles keep the outward token in an 8px gap/padding grid - so they
 * are unchanged. Stylesheet/text only - scalar / boolean assertions,
 * no happy-dom, no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

const messages = strip(read('../../src/css/features/messages.css'));
const reset = strip(read('../../src/css/base/reset.css'));
const picker = strip(read('../../src/css/components/emoji-picker.css'));
const renderer = read('../../src/js/modules/messages/message-renderer.js');

/** Declaration body of an exact `selector { ... }` rule (brace-balanced). */
function ruleFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    let prev = start - 1;
    while (prev >= 0 && /\s/.test(source[prev])) prev -= 1;
    assert.notEqual(source[prev], ',', `${selector} must be an exact selector, not a group member`);
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

/** Reach (px) of the global reset focus outline: width + offset. */
function globalReach() {
    const m = reset.match(
        /:focus-visible\s*\{\s*outline:\s*([0-9.]+)px solid var\(--ring\);\s*outline-offset:\s*([0-9.]+)px;/,
    );
    assert.ok(m, 'global reset :focus-visible outline anatomy');
    return Number(m[1]) + Number(m[2]);
}

test('toolbar buttons are icon-btn controls inside .message-actions', () => {
    assert.equal(renderer.includes('class="icon-btn emoji-btn"'), true,
        'Add Reaction is an icon-btn in the toolbar');
    assert.equal(renderer.includes('class="icon-btn reply-btn"'), true,
        'Reply is an icon-btn in the toolbar');
    assert.equal(renderer.includes('<div class="message-actions">'), true);
});

test('premise: the global outline reach never fit the 2px-gap toolbar', () => {
    const reach = globalReach();
    assert.equal(reach, 4);
    const toolbar = ruleFor(messages, '.message-actions');
    const padding = Number(toolbar.match(/padding:\s*([0-9.]+)px;/)[1]);
    const reveal = messages.match(
        /\.message:hover \.message-actions,\s*\.message:focus-within \.message-actions\s*\{([^}]*)\}/,
    );
    assert.ok(reveal, 'toolbar reveal rule with the button gap');
    const gap = Number(reveal[1].match(/gap:\s*([0-9.]+)px;/)[1]);
    assert.equal(gap, 2);
    assert.equal(padding, 4);
    assert.ok(gap < reach, 'the next button covers the focused right outline arm');
    assert.ok(padding <= reach, 'top/bottom arms only just touch the toolbar border');
});

test('premise: reaction chips and sticker tiles fit the outward ring', () => {
    const reach = globalReach();
    const chips = ruleFor(messages, '.message-reactions');
    const chipGap = Number(chips.match(/gap:\s*([0-9.]+)px;/)[1]);
    assert.equal(chipGap, reach,
        'reaction-chip outline band ends exactly at the neighbour edge - not covered');
    const sticker = ruleFor(picker, '.sticker-grid-layout');
    const stickerGap = Number(sticker.match(/gap:\s*([0-9.]+)px\s*!important;/)[1]);
    const stickerPad = Number(sticker.match(/padding:\s*([0-9.]+)px;/)[1]);
    assert.ok(stickerGap >= reach && stickerPad >= reach,
        'sticker gap/padding fit the outward --focus-ring reach');
});

test('the toolbar button draws a layout-neutral inset focus ring', () => {
    const focus = ruleFor(messages, '.message-actions .icon-btn:focus-visible');
    assert.equal(/outline:\s*none\s*;/.test(focus), true,
        'component overrides the normal-theme global outline at its specificity');
    assert.equal(
        /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/.test(focus), true,
        'keyboard focus draws the 2px --ring marker inset, inside the button',
    );
    assert.equal(focus.includes('var(--focus-ring)'), false,
        'the outward --focus-ring token is covered between 2px-gap buttons');
    assert.equal(/outline(?!-offset)\s*:(?!\s*none)/.test(focus), false,
        'no new outline colour declaration in the focus rule');
    assert.equal(/(^|[^-])(width|height|padding|margin)\s*:/.test(focus), false,
        'the focus rule must not change button or toolbar geometry');
});

test('forced-colors still supplies the CanvasText outline', () => {
    assert.match(reset, /@media \(forced-colors: active\)/);
    assert.match(reset, /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important/,
        'global forced-colors outline wins once author shadows are stripped');
});
