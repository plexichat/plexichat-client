/**
 * User panel RTL layout guard.
 *
 * The user panel is the bottom bar of the channel sidebar. Its
 * direction-bearing offsets were physical: the action row was pushed to the
 * right with `margin-left: auto`, the kebab menu was anchored with
 * `right: 12px`, and its rows were `text-align: left`. In LTR that is
 * correct; under `dir=rtl` the button the menu belongs to moves to the left
 * edge while the menu stays pinned to the right, so it detaches from its
 * trigger and can overflow the inline-start side of the viewport.
 *
 * Logical properties (`margin-inline-start`, `inset-inline-end`,
 * `text-align: start`) resolve to the exact same values in LTR and follow
 * the writing direction when it flips, so this is a no-op for the current
 * LTR-only UI and correct once a direction is set.
 *
 * This test reads the stylesheet as text and asserts the rule/property
 * exists; it never builds a DOM (no happy-dom deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/layout/user-panel.css', import.meta.url),
    'utf8',
);

/** Index of the `}` matching the `{` at `open`. */
function blockEnd(text, open) {
    let depth = 0;
    for (let i = open; i < text.length; i += 1) {
        if (text[i] === '{') depth += 1;
        else if (text[i] === '}') {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    return text.length - 1;
}

/** Declaration block for an exact selector prelude. */
function ruleFor(css, selector) {
    const escaped = selector.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`${escaped}\\s*\\{`).exec(css);
    assert.ok(match, `${selector} not found in user-panel.css`);
    const open = css.indexOf('{', match.index);
    assert.notEqual(open, -1, `no declaration block for ${selector}`);
    return css.slice(open + 1, blockEnd(css, open));
}

const userActions = ruleFor(source, '.user-actions');
const toolsMenu = ruleFor(source, '.user-tools-menu');
const toolsItem = ruleFor(source, '.user-tools-item');

test('user panel actions are pushed to the inline-start edge', () => {
    assert.match(
        userActions,
        /margin-inline-start:\s*auto\s*;/,
        '.user-actions must use margin-inline-start: auto so the action row ' +
        'stays on the panel end edge when dir=rtl flips it',
    );
    assert.doesNotMatch(userActions, /margin-left:/);
});

test('user tools menu anchors to the inline-end edge', () => {
    assert.match(
        toolsMenu,
        /inset-inline-end:\s*12px\s*;/,
        '.user-tools-menu must anchor with inset-inline-end so it stays ' +
        'attached to the kebab button in RTL',
    );
    assert.doesNotMatch(toolsMenu, /(?:^|[;\s])right:\s*12px/);
});

test('user tools rows align with the writing direction', () => {
    assert.match(
        toolsItem,
        /text-align:\s*start\s*;/,
        '.user-tools-item labels must align to start, not physical left',
    );
    assert.doesNotMatch(toolsItem, /text-align:\s*left/);
});
