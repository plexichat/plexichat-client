/**
 * Guards the --text-on-accent design token.
 *
 * `.plexisum-cellpicker-cell.is-selected`, its non-colour check glyph, and
 * `.plexistash-version-quick-restore:hover` paint accent fills and read
 * `var(--text-on-accent, ...)`. The token was never defined, so every one of
 * them kept the white fallback: white on the default teal accent measures
 * ~1.85:1, far below WCAG AA. Define it as an alias of the canonical
 * --color-primary-contrast (black), which clears AA on every accent chip.
 * Both the cell picker (a resting button label) and the PlexiStash
 * version-restore hover bind their fallback to that same dark luminance
 * (#000).
 *
 * Scalar/attribute assertions only: stylesheets are read as text, no DOM is
 * built and no parsed style objects are deep-diffed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const tokens = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const plexisum = readFileSync(
    new URL('../../src/css/suite/plexisum.css', import.meta.url),
    'utf8',
);
const plexistash = readFileSync(
    new URL('../../src/css/suite/plexistash.css', import.meta.url),
    'utf8',
);

test('--text-on-accent is defined as an alias of --color-primary-contrast', () => {
    assert.match(tokens, /--text-on-accent:\s*var\(--color-primary-contrast\)\s*;/);
    // No magic white ink -- the alias resolves through the canonical token.
    assert.doesNotMatch(tokens, /--text-on-accent:\s*(rgb|oklch|#)/);
});

test('the on-accent label token resolves to the dark AA-safe ink', () => {
    assert.match(tokens, /--color-primary-contrast:\s*oklch\(0% 0 0deg\)\s*;/);
});

test('accent-filled controls consume --text-on-accent', () => {
    assert.equal(plexisum.includes('color: var(--text-on-accent, #000);'), true,
        'the PlexiSum cell picker no longer consumes the token with a dark fallback');
    assert.equal(plexistash.includes('color: var(--text-on-accent, #000);'), true,
        'the PlexiStash version-restore hover no longer consumes the token with a dark fallback');
});
