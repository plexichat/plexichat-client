/**
 * The inline reply reference (`.message-reply-ref`) is the only visual link a
 * reply carries back to its parent message. Its declaration used
 * `padding: 0 4px` — zero vertical breathing and only 4px from the 2px accent
 * bar, so the icon/author/quote preview crowded the parent link. Bring it onto
 * the existing spacing scale (`--space-3xs` / `--space-2`) so the chip breathes
 * off the accent bar and the author row without a new magic value.
 *
 * String/scalar assertions only — no happy-dom DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
);
const tokens = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

/** Declaration block for the first exact selector match. */
function ruleFor(css, selector) {
    const at = css.indexOf(selector);
    assert.notEqual(at, -1, `${selector} not found in messages.css`);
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

test('reply parent link uses spacing tokens instead of cramped 0 4px padding', () => {
    const ref = ruleFor(source, '.message-reply-ref');
    assert.match(
        ref,
        /padding:\s*var\(--space-3xs\)\s+var\(--space-2\)\s*;/,
        '.message-reply-ref must breathe off the accent bar with spacing tokens',
    );
    assert.doesNotMatch(
        ref,
        /padding:\s*0\s+4px\s*;/,
        '.message-reply-ref must not keep the cramped zero-vertical padding',
    );
    assert.match(ref, /border-inline-start:\s*2px solid var\(--accent\)\s*;/, 'parent-link accent bar still present on the leading edge');
});

test('the padding tokens are existing design tokens', () => {
    assert.match(tokens, /--space-3xs:\s*2px\s*;/, '--space-3xs must be an existing token');
    assert.match(tokens, /--space-2:\s*8px\s*;/, '--space-2 must be an existing token');
});
