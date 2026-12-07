/**
 * WCAG 1.4.10 reflow guard for the PlexiStash file-preview header.
 *
 * `.plexistash-viewer-head` was a `flex` row with a fixed `gap:10px` and no
 * wrapping. createFilePreview() mounts an icon, a title/meta copy column and
 * an actions cluster there: the cluster holds "Details" and "Download"
 * icon+label buttons plus the close icon, itself a `flex` row with a fixed
 * `gap:4px` and no wrapping. The host `.plexistash-viewer` clips overflow and
 * narrows toward ~272px at a 320px viewport / 200% zoom, so the trailing
 * Download / close segments were pushed out of view with no way to scroll
 * while the title column collapsed. Let both rows wrap onto token-spaced
 * lines while keeping a single row whenever the segments fit; every labelled
 * segment stays one line. Geometry only: colours, type, padding and the
 * segment set are untouched.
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

test('preview header keeps its icon, copy column and action chrome', () => {
    const head = blockFor('.plexistash-viewer-head');
    assert.match(head, /display:\s*flex\b/, 'segments stay a flex row');
    assert.match(head, /align-items:\s*center\b/, 'segments stay vertically centered');
    assert.match(head, /padding:\s*10px 12px\s*;/, 'header padding unchanged');
    assert.match(head, /border-bottom:\s*1px solid var\(--border\)\s*;/, 'header rule unchanged');
    assert.match(head, /background:\s*var\(--bg-secondary\)\s*;/, 'header fill unchanged');

    const icon = blockFor('.plexistash-viewer-appicon');
    assert.match(icon, /flex:\s*0 0 auto\b/, 'file-type icon stays atomic');
    const copy = blockFor('.plexistash-viewer-copy');
    assert.match(copy, /min-width:\s*0\b/, 'title column stays shrinkable');
});

test('preview header reflows its segments instead of clipping the actions', () => {
    const head = blockFor('.plexistash-viewer-head');
    assert.match(head, /flex-wrap:\s*wrap\b/, 'segments must wrap in the narrow viewer');
    assert.doesNotMatch(head, /flex-wrap:\s*nowrap\b/);
    assert.match(head, /gap:\s*var\(--space-xs\)\s+var\(--space-3\)\s*;/, 'row and column gaps are token-backed');
    assert.doesNotMatch(head, /gap:\s*var\(--space-xs\)\s*;/, 'column gap is explicitly set');
    assert.doesNotMatch(head, /(?:^|[;\s])gap:\s*\d+px\s*;/, 'no hard-coded pixel gap remains');
});

test('action cluster wraps its icon+label buttons', () => {
    const actions = blockFor('.plexistash-viewer-actions');
    assert.match(actions, /display:\s*flex\b/, 'actions stay a flex row');
    assert.match(actions, /align-items:\s*center\b/, 'actions stay vertically centered');
    assert.match(actions, /margin-left:\s*auto\b/, 'actions stay right-aligned when they fit');
    assert.match(actions, /flex-wrap:\s*wrap\b/, 'the icon+label buttons must wrap when narrow');
    assert.doesNotMatch(actions, /flex-wrap:\s*nowrap\b/);
    assert.match(actions, /gap:\s*var\(--space-xs\)\s+var\(--space-xs\)\s*;/, 'old 4px gap, token-backed');
    assert.doesNotMatch(actions, /gap:\s*var\(--space-xs\)\s*;/, 'both gaps are explicitly set');
    assert.doesNotMatch(actions, /(?:^|[;\s])gap:\s*\d+px\s*;/, 'no hard-coded pixel gap remains');
});

test('each labelled header segment stays a single line', () => {
    const seg = blockContaining('.plexistash-viewer-head .plexistash-viewer-appicon,');
    assert.match(seg, /white-space:\s*nowrap\b/, 'icon segment stays atomic');
    const copy = blockContaining('.plexistash-viewer-head .plexistash-viewer-copy strong,');
    assert.match(copy, /white-space:\s*nowrap\b/, 'title stays one line');
    const btns = blockContaining('.plexistash-viewer-head .plexistash-viewer-actions > *');
    assert.match(btns, /white-space:\s*nowrap\b/, 'icon+label action buttons stay atomic');
});

test('spacing tokens resolve to the original gaps', () => {
    assert.match(TOKENS, /--space-3:\s*12px\s*;/, '--space-3 must remain 12px');
    assert.match(TOKENS, /--space-1:\s*4px\s*;/, '--space-1 must remain 4px');
    assert.match(TOKENS, /--space-xs:\s*var\(--space-1\)\s*;/, '--space-xs aliases --space-1');
});

test('live markup mounts icon+label segments inside a clipped viewer', () => {
    assert.ok(JS.includes("header.className = 'plexistash-viewer-head';"), 'missing preview header');
    assert.ok(JS.includes("actions.className = 'plexistash-viewer-actions';"), 'missing actions cluster');
    assert.ok(JS.includes("header.append(appIcon, copy, actions);"), 'segments mount in one row');
    assert.ok(JS.includes("details.append(icon('info'), document.createTextNode(' Details'));"),
        'Details is an icon+label segment');
    assert.ok(JS.includes("download.append(icon('download-simple'), document.createTextNode(' Download'));"),
        'Download is an icon+label segment');
    assert.ok(JS.includes("closeButton.appendChild(icon('x'));"), 'close icon segment remains');

    const viewer = blockFor('.plexistash-viewer');
    assert.match(viewer, /overflow:\s*hidden\s*;/, 'the viewer shell clips its overflow');
    assert.match(viewer, /width:\s*min\(1040px,\s*100%\)\s*;/, 'viewer narrows with the viewport');
});

test('fix is geometry-only: no colour or type token changed', () => {
    for (const selector of ['.plexistash-viewer-head', '.plexistash-viewer-actions']) {
        const block = blockFor(selector);
        assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/, 'no literal colour introduced');
    }
    const head = blockFor('.plexistash-viewer-head');
    assert.match(head, /background:\s*var\(--bg-secondary\)\s*;/, 'fill token untouched');
    const actions = blockFor('.plexistash-viewer-actions');
    assert.match(actions, /margin-left:\s*auto\s*;/, 'alignment untouched');
});
