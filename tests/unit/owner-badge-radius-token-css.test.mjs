/**
 * Owner badge radius token guard.
 *
 * `.owner-badge` carried a hard-coded `border-radius: 4px`, duplicating the
 * `--radius-sm: 4px` token from variables.css. Binding the badge to that token
 * keeps the 4px geometry identical via the fallback while placing the radius
 * on the shared design scale.
 *
 * Static CSS string/scalar assertions only -- no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/components/badges.css', import.meta.url), 'utf8');
const variables = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

/** Declaration body of the first exact `selector { ... }` rule. */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

test('owner badge radius comes from the shared small-radius token', () => {
    const block = blockFor('.owner-badge');
    assert.match(
        block,
        /border-radius:\s*var\(--radius-sm,\s*4px\)\s*;/,
        'owner badge radius must use the --radius-sm token',
    );
});

test('owner badge drops the hard-coded 4px radius literal', () => {
    const block = blockFor('.owner-badge');
    assert.doesNotMatch(
        block,
        /border-radius:\s*4px\s*;/,
        'the duplicated 4px literal must not remain on the owner badge',
    );
});

test('--radius-sm keeps the previous 4px geometry', () => {
    assert.match(
        variables,
        /--radius-sm:\s*4px\s*;/,
        'the token must preserve the exact pre-existing 4px radius',
    );
});

test('owner badge appearance is unchanged', () => {
    const block = blockFor('.owner-badge');
    assert.match(block, /font-size:\s*var\(--text-2xs\)\s*;/);
    assert.match(block, /padding:\s*2px 6px\s*;/);
    assert.match(block, /background:\s*var\(--warning\)\s*;/);
    assert.match(block, /color:\s*var\(--bg-primary\)\s*;/);
    assert.match(block, /margin-left:\s*4px\s*;/);
    assert.match(block, /font-weight:\s*600\s*;/);
});
