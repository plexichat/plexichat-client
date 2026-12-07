/**
 * Visual regression guard for the notifications empty state.
 *
 * The empty dropdown used ad-hoc `40px 20px` / `0.8125rem` values and no
 * line-height, unlike every other empty state in the codebase which is
 * centered and built from design tokens. Assertions stay on the CSS text
 * (strings/scalars only): no happy-dom DOM deep-diff, which OOMs here.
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

test('notification-empty uses design tokens instead of magic values', () => {
    const block = ruleBlock(headerCss, '.notification-empty');
    assert.match(block, /padding:\s*var\(--space-2xl\)\s+var\(--space-md\)/);
    assert.match(block, /font-size:\s*var\(--text-sm\)/);
    assert.match(block, /line-height:\s*var\(--leading-normal\)/);
    assert.doesNotMatch(block, /40px|0\.8125rem/);
});

test('notification-empty is centered like the other empty states', () => {
    const block = ruleBlock(headerCss, '.notification-empty');
    assert.match(block, /display:\s*flex/);
    assert.match(block, /align-items:\s*center/);
    assert.match(block, /justify-content:\s*center/);
});

test('the referenced tokens exist in the design system', () => {
    for (const token of ['--space-2xl', '--space-md', '--text-sm', '--leading-normal']) {
        assert.match(variablesCss, new RegExp(`${token}:`));
    }
});
