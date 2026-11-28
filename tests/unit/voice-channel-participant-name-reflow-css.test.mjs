/**
 * WCAG 1.4.10 reflow guard for the sidebar voice-channel participants popover.
 *
 * `.voice-channel-participant` is a `display: flex` row and its name is a
 * `flex: 1` child holding a server-supplied username, which may arrive as one
 * unbreakable token. With the default `min-width: auto` that child kept its
 * min-content width, so it refused to shrink and overflowed the 250px-capped
 * `.voice-channel-participants` popover instead of ellipsizing. Sibling flex
 * text children in the same component (`.channel-item > span`,
 * `.voice-participant-name`) already set `min-width: 0`; this one did not.
 *
 * Scalar CSS-contract assertions only -- no DOM, no happy-dom.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/layout/sidebar.css', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(css, selector) {
    const at = css.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found in sidebar.css`);
    const open = at + selector.length + 1;
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('voice participant name shrinks below its min-content width and ellipsizes', () => {
    const block = ruleFor(source, '.voice-channel-participant-name');
    assert.match(block, /flex:\s*1\s*;/, 'name must stay a flex: 1 child');
    assert.match(block, /min-width:\s*0\s*;/, 'name must have a zero min-width floor');
    assert.match(block, /white-space:\s*nowrap\s*;/, 'name stays a single line');
    assert.match(block, /overflow:\s*hidden\s*;/, 'name keeps its clip');
    assert.match(block, /text-overflow:\s*ellipsis\s*;/, 'overflowed text must ellipsize');
});

test('name remains a flex child of the capped participants popover', () => {
    const row = ruleFor(source, '.voice-channel-participant');
    assert.match(row, /display:\s*flex\b/, 'participant row stays a flex row');

    const popover = ruleFor(source, '.voice-channel-participants');
    assert.match(popover, /max-width:\s*250px\b/, 'popover width cap must stay');
});
