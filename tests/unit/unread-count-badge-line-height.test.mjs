/**
 * Unread-count badge vertical alignment regression.
 *
 * `.unread-count-badge` is a fixed-height (18px), border-box pill with 2px
 * vertical padding, leaving a 14px content box. It inherited the body's
 * --leading-normal (1.5) line-height, so the 11px (--text-2xs) bold count —
 * which renders as the 3-character label "99+" — produced a ~16.5px line box
 * that bled past the rounded pill and sat out of line with the channel row.
 * The fix clamps the label with the tight line-height token already used for
 * single-line UI rows, so the text fits inside the 14px content box.
 *
 * This asserts the CSS only (string/scalar) — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const badgeCss = readFileSync(
    new URL('../../src/css/components/badges.css', import.meta.url),
    'utf8',
);
const tokensCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(css, selector) {
    const at = css.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found`);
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

test('unread-count badge clamps its line height with the tight token', () => {
    const block = ruleFor(badgeCss, '.unread-count-badge');
    assert.match(block, /line-height:\s*var\(--leading-tight\)\s*;/);
    assert.doesNotMatch(block, /line-height:\s*var\(--leading-normal\)\s*;/);
});

test('the badge still uses the token-driven text size and fixed pill box', () => {
    const block = ruleFor(badgeCss, '.unread-count-badge');
    assert.match(block, /font-size:\s*var\(--text-2xs\)\s*;/);
    assert.match(block, /height:\s*18px\s*;/);
    assert.match(block, /padding:\s*2px 6px\s*;/);
});

test('--leading-tight is the existing tight token (1.25), tighter than body', () => {
    assert.match(tokensCss, /--leading-tight:\s*1\.25\s*;/);
    assert.match(tokensCss, /--leading-normal:\s*1\.5\s*;/);
});
