/**
 * WCAG 1.4.10 reflow guard for the PlexiSum offline-queue header row.
 *
 * `.poff-header` was a `display:flex` row with a fixed `gap: 0.6rem` and no
 * wrapping. renderOfflineQueue() mounts four labelled segments in it: the
 * connection status, the "N operations queued" counter (margin-right:auto),
 * the "Reconnect now" button and the dismiss button. The offline panel is
 * pinned under the PlexiSum toolbar in a workspace pane that narrows at
 * 320px / 200% zoom, where the trailing buttons could not stack beneath the
 * status/counter -- they lost alignment and were pushed out of view. The fix
 * wraps the row onto token-spaced lines (`flex-wrap: wrap`, column-gap kept
 * at the original 0.6rem, `row-gap: var(--space-xs)`) while each labelled
 * segment stays one line. Geometry only: colours, type, padding and the
 * segment set are untouched.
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

test('offline header stays a column-spaced flex row', () => {
    const row = blockFor('.poff-header');
    assert.match(row, /display:\s*flex\b/, 'segments stay a flex row');
    assert.match(row, /align-items:\s*center\b/, 'segments stay vertically centered');
    assert.match(row, /gap:\s*var\(--space-xs\)\s+0\.6rem\s*;/, 'original 0.6rem column gap is preserved');
});

test('offline header reflows its segments onto token-spaced rows', () => {
    const row = blockFor('.poff-header');
    assert.match(row, /flex-wrap:\s*wrap\b/, 'segments must wrap in the narrow pane');
    assert.doesNotMatch(row, /flex-wrap:\s*nowrap\b/);
    assert.match(row, /gap:\s*var\(--space-xs\)\s+0\.6rem\s*;/, 'wrapped rows use a token-backed gap');
    assert.doesNotMatch(row, /(?:^|[;\s])gap:\s*\d/, 'no hard-coded pixel gap remains in the header');
});

test('each labelled offline-header segment stays a single line when wrapped', () => {
    assert.ok(hasNowrap('.poff-status'), 'connection status is atomic');
    assert.ok(hasNowrap('.poff-count'), 'queued-operation counter is atomic');
    assert.ok(hasNowrap('.poff-reconnect'), 'Reconnect now button is atomic');
    assert.ok(hasNowrap('.poff-dismiss'), 'dismiss button is atomic');
});

test('footer keeps its original single-row geometry', () => {
    const footer = blockFor('.poff-footer');
    assert.match(footer, /display:\s*flex\b/);
    assert.match(footer, /gap:\s*0\.6rem\s*;/);
    assert.doesNotMatch(footer, /flex-wrap:/, 'single-button footer needs no wrapping');
});

test('spacing token resolves to the 4px row gap', () => {
    assert.match(TOKENS, /--space-xs:\s*var\(--space-1\)\s*;/, '--space-xs aliases --space-1');
    assert.match(TOKENS, /--space-1:\s*4px\s*;/, '--space-1 must remain 4px');
});

test('live markup mounts the multi-segment offline-header row', () => {
    assert.match(JS, /className = 'poff-header'/, 'missing header row');
    assert.match(JS, /className = 'poff-status'/, 'missing connection status segment');
    assert.match(JS, /className = 'poff-count'/, 'missing queued-operation counter segment');
    assert.match(JS, /poff-reconnect/, 'missing Reconnect now button');
    assert.match(JS, /poff-dismiss/, 'missing dismiss button');
    assert.match(JS, /header\.append\(status, count, reconnect, dismiss\)/, 'four segments mount in the header row');
});
