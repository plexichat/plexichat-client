/**
 * WCAG 1.4.10 reflow guard for the PlexiBoard (whiteboard) toolbar row.
 *
 * `.whiteboard-toolbar` was a `display:flex` row with a fixed `gap:12px` and
 * no wrapping. openWhiteboard() mounts ~20 icon+label segments in it: two
 * field controls (palette / stroke width), the tool buttons, the zoom
 * readout, the live status pill, participant chips and the read-only badge.
 * The modal shell (`.whiteboard-content`) clips overflow and the embedded
 * artifact host can be ~195px wide, so at 320px / 200% zoom the trailing
 * status / participant / read-only segments were pushed out of view with no
 * way to scroll. The fix lets the row wrap onto token-spaced lines
 * (`flex-wrap: wrap`, `column-gap: var(--space-3)` = old 12px,
 * `row-gap: var(--space-xs)`) while each labelled segment stays one line.
 * Geometry only: colours, type, padding and the segment set are untouched.
 *
 * Scalar string/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/features/whiteboard.css', import.meta.url),
    'utf8',
);
const TOKENS = fs.readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const JS = fs.readFileSync(
    new URL('../../src/js/whiteboard/lifecycle.js', import.meta.url),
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

function blockContaining(needle) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let match;
    while ((match = re.exec(plain)) !== null) {
        if (match[1].includes(needle)) return match[2];
    }
    assert.fail(`missing CSS rule containing: ${needle}`);
}

test('toolbar keeps its single-line flex-row chrome', () => {
    const bar = blockFor('.whiteboard-toolbar');
    assert.match(bar, /display:\s*flex\b/, 'segments stay a flex row');
    assert.match(bar, /align-items:\s*center\b/, 'segments stay vertically centered');
    assert.match(bar, /padding:\s*8px 12px\s*;/, 'bar padding unchanged');
    assert.match(bar, /border-bottom:\s*1px solid var\(--border, var\(--bg-tertiary\)\)\s*;/, 'bottom border unchanged');
    assert.match(bar, /flex-shrink:\s*0\s*;/, 'bar keeps its fixed-chrome behaviour');
    assert.match(bar, /background:\s*var\(--bg-tertiary, var\(--bg-secondary\)\)\s*;/, 'bar fill unchanged');
});

test('toolbar reflows segments onto token-spaced rows instead of clipping them', () => {
    const bar = blockFor('.whiteboard-toolbar');
    assert.match(bar, /flex-wrap:\s*wrap\b/, 'segments must wrap in the narrow pane');
    assert.doesNotMatch(bar, /flex-wrap:\s*nowrap\b/);
    assert.match(bar, /gap:\s*var\(--space-xs\)\s+var\(--space-3\)\s*;/, 'row and column gaps stay token-backed');
    assert.doesNotMatch(bar, /gap:\s*var\(--space-xs\)\s*;/, 'column gap is explicitly set');
    assert.doesNotMatch(bar, /(?:^|[;\s])gap:\s*\d+px\s*;/, 'no hard-coded pixel gap remains');

    const seg = blockContaining('.whiteboard-toolbar .whiteboard-hint');
    assert.match(seg, /white-space:\s*nowrap\b/, 'labelled segments stay one line when wrapped');
});

test('spacing tokens resolve to the old column gap and the new row gap', () => {
    assert.match(TOKENS, /--space-3:\s*12px\s*;/, '--space-3 must remain 12px');
    assert.match(TOKENS, /--space-1:\s*4px\s*;/, '--space-1 must remain 4px');
    assert.match(TOKENS, /--space-xs:\s*var\(--space-1\)\s*;/, '--space-xs aliases --space-1');
});

test('live markup mounts the multi-segment toolbar inside a clipped modal', () => {
    const marker = '<div class="whiteboard-toolbar">';
    const start = JS.indexOf(marker);
    assert.notEqual(start, -1, 'missing whiteboard toolbar markup in lifecycle.js');
    const body = JS.slice(start, start + 9000);
    for (const key of [
        'whiteboard-field',
        'whiteboard-tool-btn',
        'whiteboard-zoom-level',
        'whiteboard-status',
        'whiteboard-participants',
        'whiteboard-readonly-badge',
    ]) {
        assert.ok(body.includes(key), `missing toolbar segment: ${key}`);
    }
    const buttons = (body.match(/whiteboard-tool-btn/g) || []).length;
    assert.ok(buttons >= 10, `expected many icon+label segments, saw ${buttons}`);

    const modal = blockFor('.whiteboard-content');
    assert.match(modal, /overflow:\s*hidden\s*;/, 'the modal shell clips its overflow');
});

test('fix is geometry-only: no colour or type token changed', () => {
    const bar = blockFor('.whiteboard-toolbar');
    assert.doesNotMatch(bar, /#[0-9a-fA-F]{3,8}\b/, 'no literal colour introduced');
    assert.match(bar, /padding:\s*8px 12px\s*;/, 'padding untouched');
    assert.match(bar, /background:\s*var\(--bg-tertiary, var\(--bg-secondary\)\)\s*;/, 'fill token untouched');
});
