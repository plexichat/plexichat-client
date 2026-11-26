/**
 * Divider/section-separator token regression.
 *
 * Component CSS (notably the Plexiscribe proofreading list) separates rows and
 * sections with `var(--border-subtle, rgb(255 255 255 / 0.06..0.1))`. But
 * `--border-subtle` was never defined in the design system, so EVERY theme fell
 * back to a 6-10% white hairline that is effectively invisible on the dark
 * surfaces these lists render on (--bg-tertiary is oklch(19%)). Defining the
 * token as an alias of the existing --border makes those separators visible
 * and theme-aware (it tracks each theme's --border) without introducing a new
 * magic colour.
 *
 * This test reads stylesheets as text and asserts the rule/property exists;
 * it never builds a DOM (no happy-dom deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const tokens = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const plexiscribe = readFileSync(
    new URL('../../src/css/features/plexiscribe.css', import.meta.url),
    'utf8',
);

test('--border-subtle is defined as an alias of the existing --border token', () => {
    assert.match(tokens, /--border-subtle:\s*var\(--border\)\s*;/);
    // No new magic colour value — the alias resolves through the theme token.
    assert.doesNotMatch(tokens, /--border-subtle:\s*(rgb|oklch|#)/);
});

test('divider/separator rules actually consume --border-subtle', () => {
    // The proofreading list row separator is one such consumer; with the
    // token now defined, its faint fallback no longer wins.
    const at = plexiscribe.indexOf('.plexiscribe-proof-row {');
    assert.notEqual(at, -1, 'proof-row separator rule not found');
    const open = plexiscribe.indexOf('{', at);
    let depth = 0;
    let body = '';
    for (let i = open; i < plexiscribe.length; i += 1) {
        if (plexiscribe[i] === '{') depth += 1;
        else if (plexiscribe[i] === '}') {
            depth -= 1;
            if (depth === 0) {
                body = plexiscribe.slice(open + 1, i);
                break;
            }
        }
    }
    assert.match(body, /border-bottom:\s*1px solid var\(--border-subtle,/);
});
