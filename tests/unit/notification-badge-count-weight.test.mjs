/**
 * Notification count badge legibility regression.
 *
 * `.notification-badge` renders the unread notification count at --text-2xs
 * (11px). It carried a raw `font-weight: 600` left over from before the weight
 * scale existed, while the sibling count badge `.unread-count-badge` in the
 * same file renders its 11px digits at 700. At 11px the lighter weight makes
 * single/two-digit counts harder to read, and the raw value bypassed the
 * design token entirely. The fix raises the label to --weight-bold (700) to
 * match the established count-badge treatment.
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

test('notification count label uses the bold weight token, not a raw value', () => {
    const block = ruleFor(badgeCss, '.notification-badge');
    assert.match(block, /font-weight:\s*var\(--weight-bold\)\s*;/);
    assert.doesNotMatch(block, /font-weight:\s*600\s*;/);
});

test('notification badge still uses the token-driven micro text size', () => {
    const block = ruleFor(badgeCss, '.notification-badge');
    assert.match(block, /font-size:\s*var\(--text-2xs\)\s*;/);
});

test('its weight matches the sibling unread count badge (700)', () => {
    assert.match(ruleFor(badgeCss, '.unread-count-badge'), /font-weight:\s*700\s*;/);
    assert.match(tokensCss, /--weight-bold:\s*700\s*;/);
    assert.match(tokensCss, /--text-2xs:\s*0\.6875rem\s*;/);
});
