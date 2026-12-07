/**
 * Visual regression guard for the notifications fetch-error state.
 *
 * `.notification-error` is emitted on the retryable error row in
 * notifications.js but had no CSS rule of its own. It inherited
 * `.notification-empty`'s flex-row centring, which placed the "Could not load
 * notifications." copy and the Retry button side by side with no gap inside
 * the narrow bell dropdown. The fix stacks them vertically with token spacing.
 * Scalar/CSS-text assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const headerCss = readFileSync(new URL('../../src/css/layout/header.css', import.meta.url), 'utf8');
const variablesCss = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

function ruleBlock(css, selector) {
    const start = css.indexOf(selector);
    assert.notEqual(start, -1, `expected a ${selector} rule`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.ok(open !== -1 && close > open, `expected ${selector} to be a rule block`);
    return css.slice(open + 1, close);
}

test('notification-error stacks the error copy above the retry action', () => {
    const block = ruleBlock(headerCss, '.notification-error {');
    assert.match(block, /flex-direction:\s*column\b/,
        'error copy and Retry button must stack, not collide on one flex row');
    assert.match(block, /gap:\s*var\(--space-md\)/,
        'vertical spacing must come from a design token, not a magic value');
});

test('the referenced spacing token exists in the design system', () => {
    assert.match(variablesCss, /--space-md:/);
});
