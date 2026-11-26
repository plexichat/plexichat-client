/**
 * WCAG 1.4.10 reflow guard for the PlexiScript status bar.
 *
 * `.plexiscript-statusbar` is a `white-space: nowrap` flex row that clips its
 * own overflow (`overflow: hidden`). `updateStatusBar()` in src/js/plexiscript.js
 * mounts five icon+label spans in that row (filename, language, Ln/Col, lines,
 * KB), and presence / breakpoint / remote-active badges are appended to the
 * same row. At a 320px viewport / 200% zoom the row is wider than the clipped
 * bar, so the trailing segments were cut off and unreadable. The fix lets the
 * segments wrap onto token-spaced rows while keeping one row when they fit.
 *
 * Scalar string/attribute assertions only — no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);
const JS = fs.readFileSync(
    new URL('../../src/js/plexiscript.js', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector (comments stripped, line-anchored). */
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

test('status bar clips overflow and keeps each segment single-line', () => {
    const bar = blockFor('.plexiscript-statusbar');
    assert.match(bar, /display:\s*flex\b/, 'status segments stay a flex row');
    assert.match(bar, /overflow:\s*hidden\b/, 'the bar clips overflow at narrow widths');
    assert.match(bar, /white-space:\s*nowrap\b/, 'each segment remains one line');
});

test('status bar reflows its segments instead of clipping them', () => {
    const bar = blockFor('.plexiscript-statusbar');
    assert.match(bar, /flex-wrap:\s*wrap\b/, 'segments must wrap at 320px / 200% zoom');
    assert.doesNotMatch(bar, /flex-wrap:\s*nowrap\b/);
    assert.match(bar, /row-gap:\s*var\(--space-xs\)\s*;/, 'wrapped rows use a token-backed gap');
    assert.match(bar, /gap:\s*var\(--space-md\)\s*;/, 'column gap is token-backed (16px)');
    assert.doesNotMatch(bar, /gap:\s*\d+px\s*;/, 'no hard-coded pixel gap remains');
});

test('the fix leaves bar colours and sizing untouched', () => {
    const bar = blockFor('.plexiscript-statusbar');
    assert.match(bar, /background:\s*#0f172a\s*;/, 'bar fill unchanged');
    assert.match(bar, /flex-shrink:\s*0\s*;/, 'bar keeps its fixed-height behaviour');
    assert.match(bar, /padding:\s*4px 12px\s*;/, 'bar padding unchanged');
});

test('live markup mounts the multi-segment nowrap row (non-vacuity)', () => {
    assert.match(JS, /class="plexiscript-statusbar"/, 'status bar is mounted in live JS');
    const marker = 'function updateStatusBar()';
    const start = JS.indexOf(marker);
    assert.notEqual(start, -1, 'missing updateStatusBar()');
    const next = JS.indexOf('\n  function ', start + marker.length);
    const body = JS.slice(start, next === -1 ? JS.length : next);
    const spans = body.match(/'<span>/g) || [];
    assert.ok(spans.length >= 5, `expected at least five status segments, found ${spans.length}`);
    for (const frag of ['ph-file-code', 'ph-code', 'ph-cursor', 'ph-text-align-left', 'ph-database']) {
        assert.ok(body.includes(frag), `missing status segment: ${frag}`);
    }
});
