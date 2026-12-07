/**
 * WCAG 1.4.10 reflow guard for the Report User modal's name row.
 *
 * `.report-user-info` is a flex row: a non-shrinking 48px `.report-user-avatar`
 * beside `.report-user-name`. friends/context-menu.js writes the server-
 * controlled `username` into that name. With the default `min-width: auto`
 * one unbreakable token fixed the name's min-content width, widening the row
 * past the modal's 480px content box and clipping the tail with no horizontal
 * scroll. The fix lets the name shrink and ellipsize on one line, scoped to
 * `.report-user-name` so the shared `.report-preview-author` styling stays put.
 *
 * Scalar string/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/components/modals-deferred.css', import.meta.url), 'utf8',
);
const JS = fs.readFileSync(
    new URL('../../src/js/friends/context-menu.js', import.meta.url), 'utf8',
);
const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for a rule with EXACTLY this one selector. */
function blockFor(selector) {
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(plain)) !== null) {
        const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
        if (sels.length === 1 && sels[0] === selector) return m[2];
    }
    assert.fail(`missing single-selector CSS rule: ${selector}`);
}

/** Declaration block for the shared font/ink rule (exact selector list). */
function sharedBlockFor(first, second) {
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(plain)) !== null) {
        const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
        if (sels.length === 2 && sels[0] === first && sels[1] === second) return m[2];
    }
    assert.fail(`missing shared CSS rule: ${first}, ${second}`);
}

function lit(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

test('report user name is a shrinkable single-line ellipsized flex child', () => {
    const name = blockFor('.report-user-name');
    assert.match(name, /min-width:\s*0\s*;/, 'name must shrink below an unbreakable token');
    assert.match(name, /white-space:\s*nowrap\s*;/, 'name stays on one line');
    assert.match(name, /overflow:\s*hidden\s*;/, 'name clips to its box instead of widening the row');
    assert.match(name, /text-overflow:\s*ellipsis\s*;/, 'clipped name ends in an ellipsis');
});

test('report user row keeps its flex geometry and fixed avatar sibling', () => {
    const row = blockFor('.report-user-info');
    assert.match(row, /display:\s*flex\b/, 'row stays a flex row');
    assert.match(row, /align-items:\s*center\b/, 'avatar and name stay vertically centred');
    assert.match(row, /gap:\s*12px\s*;/, 'original 12px row gap is preserved');
    assert.match(blockFor('.report-user-avatar'), /flex-shrink:\s*0\b/, 'avatar stays fixed-size');
});

test('fix is geometry-only and scoped away from the preview author', () => {
    const name = blockFor('.report-user-name');
    assert.doesNotMatch(name, /#[0-9a-fA-F]{3,8}\b/, 'no literal colour introduced');
    assert.doesNotMatch(name, /(?:^|[;\s])(?:font-|padding:|margin:|color:)/, 'no type/ink/spacing touched');
    const shared = sharedBlockFor('.report-preview-author', '.report-user-name');
    assert.match(shared, /font-weight:\s*600\b/, 'shared font weight untouched');
    assert.match(shared, /margin-bottom:\s*4px\b/, 'shared margin untouched');
    assert.doesNotMatch(shared, /text-overflow/, 'preview author not ellipsized by the shared rule');
});

test('live markup mounts the server-controlled name beside the avatar', () => {
    assert.match(JS, new RegExp(lit('class="report-user-info"')), 'missing flex info row');
    assert.match(JS, /display:\s*flex/, 'live row is flex');
    assert.match(JS, new RegExp(lit('class="report-user-avatar"')), 'avatar sibling exists');
    assert.match(JS, new RegExp(lit('class="report-user-name"')), 'name node is mounted');
    assert.match(JS, new RegExp(lit('nameEl.textContent = username')), 'server username is the row content');
    assert.match(JS, new RegExp(lit('modal.querySelector(".report-user-name")')), 'name node is queried for content');
});
