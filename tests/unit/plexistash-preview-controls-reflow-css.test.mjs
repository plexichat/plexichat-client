/**
 * WCAG 1.4.10 reflow guard for the PlexiStash preview control toolbar.
 *
 * `.plexistash-preview-controls` was an `inline-flex` row with a fixed
 * `gap:4px` and no wrapping. createPreviewControls() mounts ten segments in
 * it: eight 32px icon buttons (zoom +/-, reset, rotate x2, fullscreen,
 * previous / next) plus the zoom ("100%") and navigation ("1 / 12")
 * readouts. The host `.plexistash-viewer` clips overflow and shrinks toward
 * ~272px at a 320px viewport / 200% zoom, so the trailing fullscreen /
 * navigation segments were pushed out of view with no way to scroll. The fix
 * lets the row wrap onto token-spaced lines (`flex-wrap: wrap`,
 * `column-gap: var(--space-xs)` = old 4px, `row-gap: var(--space-xs)`) while
 * each labelled segment stays one line. Geometry only: colours, type,
 * padding and the segment set are untouched.
 *
 * Scalar string/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/suite/plexistash.css', import.meta.url),
    'utf8',
);
const TOKENS = fs.readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const JS = fs.readFileSync(
    new URL('../../src/js/suite/apps/plexistash/preview-controls.js', import.meta.url),
    'utf8',
);
const VIEWER = fs.readFileSync(
    new URL('../../src/js/suite/apps/plexistash/viewer.js', import.meta.url),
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

test('preview control bar keeps its single-line pill chrome', () => {
    const bar = blockFor('.plexistash-preview-controls');
    assert.match(bar, /display:\s*inline-flex\b/, 'segments stay an inline flex row');
    assert.match(bar, /align-items:\s*center\b/, 'segments stay vertically centered');
    assert.match(bar, /padding:\s*3px\s*;/, 'bar padding unchanged');
    assert.match(bar, /border:\s*1px solid var\(--border\)\s*;/, 'border unchanged');
    assert.match(bar, /border-radius:\s*999px\s*;/, 'pill chrome unchanged');
    assert.match(bar, /background:\s*var\(--bg-primary\)\s*;/, 'bar fill unchanged');
});

test('preview control bar reflows segments onto token-spaced rows instead of clipping them', () => {
    const bar = blockFor('.plexistash-preview-controls');
    assert.match(bar, /flex-wrap:\s*wrap\b/, 'segments must wrap in the narrow viewer');
    assert.doesNotMatch(bar, /flex-wrap:\s*nowrap\b/);
    assert.match(bar, /gap:\s*var\(--space-xs\)\s+var\(--space-xs\)\s*;/, 'row and column gaps stay 4px, token-backed');
    assert.doesNotMatch(bar, /gap:\s*var\(--space-xs\)\s*;/, 'both row and column gaps are explicitly set');
    assert.doesNotMatch(bar, /(?:^|[;\s])gap:\s*\d+px\s*;/, 'no hard-coded pixel gap remains');

    const seg = blockContaining('.plexistash-preview-controls .plexistash-preview-zoom-readout');
    assert.match(seg, /white-space:\s*nowrap\b/, 'labelled zoom readout stays one line');
    const nav = blockContaining('.plexistash-preview-controls .plexistash-preview-nav-readout');
    assert.match(nav, /white-space:\s*nowrap\b/, 'labelled navigation readout stays one line');
    const btn = blockContaining('.plexistash-preview-controls .plexistash-preview-ctrl,');
    assert.match(btn, /white-space:\s*nowrap\b/, 'icon control segments stay atomic');
});

test('spacing tokens resolve to the original 4px gap', () => {
    assert.match(TOKENS, /--space-1:\s*4px\s*;/, '--space-1 must remain 4px');
    assert.match(TOKENS, /--space-xs:\s*var\(--space-1\)\s*;/, '--space-xs aliases --space-1');
});

test('live markup mounts the multi-segment toolbar inside a clipped viewer', () => {
    const marker = "bar.className = 'plexistash-preview-controls';";
    assert.ok(JS.includes(marker), 'missing preview control bar markup');
    assert.ok(JS.includes("bar.setAttribute('role', 'toolbar');"), 'bar is a toolbar');
    const buttons = (JS.match(/controlButton\('/g) || []).length;
    assert.ok(buttons >= 8, `expected >=8 icon segments, saw ${buttons}`);
    assert.ok(JS.includes('plexistash-preview-zoom-readout'), 'missing zoom readout segment');
    assert.ok(JS.includes('plexistash-preview-nav-readout'), 'missing navigation readout segment');
    assert.ok(JS.includes('bar.append('), 'segments are mounted in one row');
    assert.ok(VIEWER.includes('createPreviewControls('), 'viewer mounts the control bar');

    const viewer = blockFor('.plexistash-viewer');
    assert.match(viewer, /overflow:\s*hidden\s*;/, 'the viewer shell clips its overflow');
    assert.match(viewer, /width:\s*min\(1040px,\s*100%\)\s*;/, 'viewer narrows with the viewport');
    const wrap = blockFor('.plexistash-viewer-controls-wrap');
    assert.match(wrap, /width:\s*100%\s*;/, 'control bar hosts the full narrow width');
    assert.doesNotMatch(wrap, /overflow-x:\s*auto/, 'no horizontal escape hatch for the row');
});

test('fix is geometry-only: no colour or type token changed', () => {
    const bar = blockFor('.plexistash-preview-controls');
    assert.doesNotMatch(bar, /#[0-9a-fA-F]{3,8}\b/, 'no literal colour introduced');
    assert.match(bar, /padding:\s*3px\s*;/, 'padding untouched');
    assert.match(bar, /background:\s*var\(--bg-primary\)\s*;/, 'fill token untouched');
    assert.match(bar, /border-radius:\s*999px\s*;/, 'pill radius untouched');
});
