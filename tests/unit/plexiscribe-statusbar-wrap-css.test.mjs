/**
 * WCAG 1.4.10 reflow guard for the PlexiScribe status bar (footer row).
 *
 * `.plexiscribe-statusbar` was a `display:flex` row with a fixed `gap:16px`
 * and no wrapping. `updateStatusBar()` in src/js/plexiscribe/persist.js mounts
 * six icon+label segments (words, chars, page, language, save state, zoom).
 * In the narrow artifact panel the row over-constrains: the flex segments
 * shrink until their labels wrap inside each segment, breaking the aligned
 * single-line footer. The fix lets the segments wrap onto token-spaced rows
 * (`flex-wrap: wrap`, `row-gap: var(--space-xs)`,
 * `column-gap: var(--space-md)`) while each span stays `white-space: nowrap`,
 * so a wrapped segment remains one clean line. Colours, sizes, padding and
 * the segment set are untouched.
 *
 * Scalar string/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/features/plexiscribe.css', import.meta.url),
    'utf8',
);
const TOKENS = fs.readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const JS = fs.readFileSync(
    new URL('../../src/js/plexiscribe/persist.js', import.meta.url),
    'utf8',
);

function blockFor(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(plain)) !== null) {
        const open = plain.indexOf('{', match.index + match[0].length - 1);
        const close = plain.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        return plain.slice(open + 1, close);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

test('status bar keeps its single-line flex-row chrome', () => {
    const bar = blockFor('.plexiscribe-statusbar');
    assert.match(bar, /display:\s*flex\b/, 'status segments stay a flex row');
    assert.match(bar, /align-items:\s*center\b/, 'segments stay vertically centered');
    assert.match(bar, /background:\s*var\(--bg-secondary\)\s*;/, 'bar fill unchanged');
    assert.match(bar, /padding:\s*4px 16px\s*;/, 'bar padding unchanged');
    assert.match(bar, /border-top:\s*1px solid var\(--border-strong\)\s*;/, 'top border unchanged');
    assert.match(bar, /flex-shrink:\s*0\s*;/, 'bar keeps fixed-height behaviour');
});

test('status bar reflows segments onto token-spaced rows instead of breaking labels', () => {
    const bar = blockFor('.plexiscribe-statusbar');
    assert.match(bar, /flex-wrap:\s*wrap\b/, 'segments must wrap in the narrow panel');
    assert.doesNotMatch(bar, /flex-wrap:\s*nowrap\b/);

    // The two longhands and the two-value shorthand `gap: row column` are
    // exactly equivalent. Accept either form, but only with row=--space-xs
    // and column=--space-md in that order: no reversed pair, no single value,
    // no hard-coded pixels.
    const hasLonghands =
        /column-gap:\s*var\(--space-md\)\s*;/.test(bar) &&
        /row-gap:\s*var\(--space-xs\)\s*;/.test(bar);
    const hasShorthand =
        /(?:^|[;\s])gap:\s*var\(--space-xs\)\s+var\(--space-md\)\s*;/.test(bar);
    assert.ok(
        hasLonghands || hasShorthand,
        'gaps must be token-backed: row=--space-xs (4px), column=--space-md (16px)',
    );
    assert.doesNotMatch(bar, /(?:^|[;\s])gap:\s*\d+px\s*;/, 'no hard-coded pixel gap remains');

    const span = blockFor('.plexiscribe-statusbar span');
    assert.match(span, /white-space:\s*nowrap\b/, 'each segment stays one line when wrapped');
});

test('the spacing tokens resolve to the old gap and the new row gap', () => {
    assert.match(TOKENS, /--space-4:\s*16px\s*;/, '--space-4 must remain 16px');
    assert.match(TOKENS, /--space-md:\s*var\(--space-4\)\s*;/, '--space-md aliases --space-4');
    assert.match(TOKENS, /--space-1:\s*4px\s*;/, '--space-1 must remain 4px');
    assert.match(TOKENS, /--space-xs:\s*var\(--space-1\)\s*;/, '--space-xs aliases --space-1');
});

test('live markup mounts the six-segment row (non-vacuity)', () => {
    const marker = 'function updateStatusBar()';
    const start = JS.indexOf(marker);
    assert.notEqual(start, -1, 'missing updateStatusBar() in persist.js');
    const body = JS.slice(start, start + 2600);
    for (const key of ['words', 'chars', 'page', 'language', 'save', 'zoom']) {
        assert.ok(body.includes(`data-status="${key}"`), `missing status segment: ${key}`);
    }
});
