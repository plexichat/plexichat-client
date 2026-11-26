/**
 * WCAG 1.4.10 reflow guard for the PlexiScribe find/replace toolbar row.
 *
 * `.plexiscribe-modal .modal-content.plexiscribe-content` clips its content
 * (`overflow: hidden`). `findreplace.js` mounts `.plexiscribe-findbar` as a
 * nowrap flex row holding two `min-width: 160px` inputs, a min-width count and
 * seven controls. At a 320px viewport that row is wider than the clipped
 * modal, so the trailing Replace / Replace All / Close controls were clipped
 * and unreachable. The fix lets the row wrap onto token-spaced rows.
 *
 * Scalar string/attribute assertions only — no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/plexiscribe.css', import.meta.url)),
    'utf8',
);
const JS = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/plexiscribe/findreplace.js', import.meta.url)),
    'utf8',
);

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('find/replace bar wraps its controls instead of clipping them', () => {
    const bar = blockFor('.plexiscribe-findbar');
    assert.match(bar, /display:\s*flex\b/, 'controls stay a single flex row when space allows');
    assert.match(bar, /flex-wrap:\s*wrap\b/, 'controls reflow instead of running past the clipped modal');
    assert.match(bar, /row-gap:\s*var\(--space-xs\)\s*;/, 'wrapped rows use a token-backed gap');
});

test('the modal clips overflow, so wrapping is necessary', () => {
    const modal = blockFor('.plexiscribe-modal .modal-content.plexiscribe-content');
    assert.match(modal, /overflow:\s*hidden\b/, 'modal clips the find bar at narrow widths');
});

test('live markup mounts the wide control row (non-vacuity)', () => {
    assert.match(JS, /className = 'plexiscribe-findbar'/, 'find bar is mounted in live JS');
    assert.match(JS, /-find-input"/, 'find input is emitted');
    assert.match(JS, /-replace-input"/, 'replace input is emitted');
    assert.match(JS, /-find-replace-all"/, 'Replace All action is emitted');
    assert.match(JS, /-find-close"/, 'close control is emitted');
});

test('the fix introduces no hard-coded colours', () => {
    const bar = blockFor('.plexiscribe-findbar');
    assert.doesNotMatch(bar, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/);
});
