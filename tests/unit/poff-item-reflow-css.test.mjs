/**
 * WCAG 1.4.10 reflow guard for the PlexiSum offline-queue item row.
 *
 * `.poff-item` was a `display:flex` row with a fixed `gap: 0.5rem` and no
 * wrapping. renderOfflineQueue() mounts three labelled segments in it: the
 * operation type (`.poff-type`), the detail / last-error copy
 * (`.poff-detail`, margin-right:auto) and the per-operation Retry button
 * (`.poff-retry-one`). The offline panel is pinned under the PlexiSum toolbar
 * in a workspace lane that narrows at 320px / 200% zoom; with a fixed gap and
 * no wrapping the trailing Retry button could not stack beneath the type /
 * detail -- it lost alignment and was pushed out of view. The fix wraps the
 * row onto token-spaced lines (`flex-wrap: wrap`, column-gap kept at 0.5rem,
 * `row-gap: var(--space-xs)`) while each labelled segment stays one line.
 * Geometry only: colours, type, padding and the segment set are untouched.
 *
 * Scalar string/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/features/suite-workspace-fixes.css', import.meta.url), 'utf8',
);
const JS = fs.readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/realtime.js', import.meta.url), 'utf8',
);
const TOKENS = fs.readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8',
);

const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');

function blockFor(selector) {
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

function hasNowrap(selector) {
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let match;
    while ((match = re.exec(plain)) !== null) {
        const sels = match[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector) && /white-space:\s*nowrap\b/.test(match[2])) return true;
    }
    return false;
}

test('offline item stays a column-spaced flex row', () => {
    const row = blockFor('.poff-item');
    assert.match(row, /display:\s*flex\b/, 'segments stay a flex row');
    assert.match(row, /align-items:\s*center\b/, 'segments stay vertically centered');
    assert.match(row, /gap:\s*var\(--space-xs\)\s+0\.5rem\s*;/, 'original 0.5rem column gap is preserved');
});

test('offline item reflows its segments onto token-spaced rows', () => {
    const row = blockFor('.poff-item');
    assert.match(row, /flex-wrap:\s*wrap\b/, 'segments must wrap in the narrow pane');
    assert.doesNotMatch(row, /flex-wrap:\s*nowrap\b/);
    assert.match(row, /gap:\s*var\(--space-xs\)\s+0\.5rem\s*;/, 'wrapped rows use a token-backed gap');
    assert.doesNotMatch(row, /(?:^|[;\s])gap:\s*\d/, 'no hard-coded pixel gap remains in the row');
});

test('each labelled offline-item segment stays a single line when wrapped', () => {
    assert.ok(hasNowrap('.poff-type'), 'operation type is atomic');
    assert.ok(hasNowrap('.poff-detail'), 'detail / last-error copy is atomic');
    assert.ok(hasNowrap('.poff-retry-one'), 'Retry button is atomic');
});

test('offline item keeps its original vertical padding', () => {
    const row = blockFor('.poff-item');
    assert.match(row, /padding:\s*0\.2rem 0\s*;/, 'row padding is unchanged');
});

test('spacing token resolves to the 4px row gap', () => {
    assert.match(TOKENS, /--space-xs:\s*var\(--space-1\)\s*;/, '--space-xs aliases --space-1');
    assert.match(TOKENS, /--space-1:\s*4px\s*;/, '--space-1 must remain 4px');
});

test('live markup mounts the multi-segment offline-item row', () => {
    assert.match(JS, /poff-item is-\$\{entry\.status\}/, 'missing item row');
    assert.match(JS, /className = 'poff-type'/, 'missing operation-type segment');
    assert.match(JS, /className = 'poff-detail'/, 'missing detail segment');
    assert.match(JS, /poff-retry-one/, 'missing Retry button');
    assert.match(JS, /item\.append\(type, detail, retryOne\)/, 'three segments mount in the item row');
});
