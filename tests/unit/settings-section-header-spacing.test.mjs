/**
 * The Applications section is the only settings section whose heading carries
 * a subtitle inside .settings-section-header. Sibling sections get their
 * heading-to-content gap from `.settings-section h2 { margin-bottom:
 * var(--space-lg) }`, but .setting-description only declares a top margin, so
 * the subtitle sat flush against the first card. The header must use the same
 * existing spacing token to restore that gap.
 *
 * String/scalar assertions only — no happy-dom DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/features/settings.css', import.meta.url),
    'utf8',
);
const tokens = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

/** Declaration block for the first exact selector match. */
function ruleFor(css, selector) {
    const at = css.indexOf(selector);
    assert.notEqual(at, -1, `${selector} not found in settings.css`);
    const open = css.indexOf('{', at + selector.length);
    assert.notEqual(open, -1, `no declaration block for ${selector}`);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    return css.slice(open + 1);
}

test('settings section header restores the heading-to-content gap with a token', () => {
    const header = ruleFor(source, '.settings-section-header');
    assert.match(
        header,
        /margin-bottom:\s*var\(--space-lg\)\s*;/,
        '.settings-section-header must match sibling heading spacing with var(--space-lg)',
    );
    assert.doesNotMatch(
        header,
        /margin-bottom:\s*\d+px\s*;/,
        '.settings-section-header must not use a new magic pixel value',
    );
});

test('--space-lg is an existing design token', () => {
    assert.match(tokens, /--space-lg:\s*var\(--space-6\)\s*;/, '--space-lg must map to the spacing scale');
    assert.match(tokens, /--space-6:\s*24px\s*;/, '--space-6 must be an existing token');
});
