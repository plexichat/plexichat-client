/**
 * Keyboard focus must not erase the selected emoji/sticker tab's shape cue.
 *
 * `.emoji-tab.active` marks the selected tab with an inset bottom bar and
 * `.emoji-tab:focus-visible` draws an inset 2px --ring focus marker. Both set
 * `box-shadow` at equal specificity (0,2,0); the focus rule comes later, so
 * focusing the selected tab - the roving tab stop, focused on open and after
 * every arrow-key switch - replaced the bar with the ring and the non-colour
 * selection cue disappeared exactly while a keyboard user was on it.
 *
 * The combined `.emoji-tab.active:focus-visible` rule keeps both shadows.
 * Stylesheet read as text only - scalar/boolean assertions, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/emoji-picker.css', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} not found`);
    const open = match.index + match[0].length - 1;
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

test('the two single-state rules still paint their own cue', () => {
    assert.match(
        ruleFor(css, '.emoji-tab.active'),
        /inset 0 -2px 0 currentcolor/,
        'the selected tab keeps its shape cue on its own',
    );
    assert.match(
        ruleFor(css, '.emoji-tab:focus-visible'),
        /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'the focused tab keeps its inset ring on its own',
    );
});

test('the focused selected tab composes the focus ring with the selection bar', () => {
    const combined = ruleFor(css, '.emoji-tab.active:focus-visible');
    assert.match(
        combined,
        /box-shadow:\s*inset 0 -2px 0 currentcolor,\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'both the bottom bar and the inset ring survive focus',
    );
    assert.equal(
        /(^|[^-])(width|height|padding)\s*:/.test(combined),
        false,
        'the combined rule must not change the 32px tab geometry',
    );
});

test('the combined rule follows both single-state rules so it wins the cascade', () => {
    const active = css.indexOf('.emoji-tab.active {');
    const focus = css.indexOf('.emoji-tab:focus-visible {');
    const combined = css.indexOf('.emoji-tab.active:focus-visible {');
    assert.notEqual(active, -1, 'base active rule exists');
    assert.notEqual(focus, -1, 'base focus rule exists');
    assert.notEqual(combined, -1, 'combined rule exists');
    assert.equal(combined > active, true, 'combined rule comes after the active rule');
    assert.equal(combined > focus, true, 'combined rule comes after the focus rule');
});
