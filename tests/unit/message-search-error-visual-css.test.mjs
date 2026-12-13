/**
 * Message-search failure state — scalar CSS-text assertions only.
 *
 * The error branch of updateResults() (src/js/modules/messages/message-ui.js)
 * used to paint "Search is unavailable" with the bare `.empty-state` class,
 * the exact same treatment as the ordinary "No messages found." empty result.
 * A failing backend therefore looked identical to zero results. It now emits
 * a `.search-error-state` modifier and voice.css gives that modifier themed
 * error ink plus a quiet, token-backed error surface. The shared empty-state
 * layout and button styling stay untouched. No happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readMessageUiSource } from './helpers/message-ui-source.mjs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(read('../../src/css/features/voice.css'));
const variables = read('../../src/css/base/variables.css');
const js = readMessageUiSource();
const mainCss = strip(read('../../src/css/layout/main-content.css'));

/** Declaration block of an exact `selector { ... }` rule. */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

test('message-ui.js emits the modifier only on the failure branch (non-vacuity)', () => {
    assert.equal(
        js.includes('class="empty-state search-error-state"><p>${escapeHtml(SEARCH_ERROR_MESSAGE)}</p></div>'),
        true,
        'the search-error branch must emit the modifier',
    );
    assert.equal(js.includes('SEARCH_ERROR_MESSAGE'), true, 'the distinct failure copy remains');
    assert.equal(
        js.includes('<div class="empty-state"><p>No messages found.</p></div>'),
        true,
        'the ordinary zero-results state keeps the bare shared class',
    );
});

test('the modifier has rules of its own', () => {
    assert.doesNotThrow(() => blockFor(css, '.search-error-state'));
    assert.doesNotThrow(() => blockFor(css, '.search-error-state p'));
});

test('the failure state gets themed error ink and a quiet error surface', () => {
    const surface = blockFor(css, '.search-error-state');
    assert.match(surface, /border:\s*1px solid color-mix\(\s*in srgb,\s*var\(--danger\)\s+\d+%,\s*var\(--border\)\s*\)\s*;/, 'themed error border');
    assert.match(surface, /border-radius:\s*var\(--radius\)\s*;/, 'token radius');
    assert.match(surface, /background:\s*color-mix\(\s*in srgb,\s*var\(--danger\)\s+\d+%,\s*transparent\s*\)\s*;/, 'quiet error tint');
    assert.match(blockFor(css, '.search-error-state p'), /color:\s*var\(--danger\)\s*;/, 'themed error ink on the message');
});

test('fix uses only theme tokens (no hard-coded colours)', () => {
    const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    for (const sel of ['.search-error-state', '.search-error-state p']) {
        assert.doesNotMatch(blockFor(css, sel), noHex, `${sel} must stay theme-aware`);
    }
});

test('referenced tokens exist in the design system', () => {
    for (const token of ['--danger', '--border', '--radius']) {
        assert.match(variables, new RegExp(`${token}:`), `${token} must be defined`);
    }
});

test('shared empty-state layout remains intact', () => {
    assert.match(blockFor(mainCss, '.empty-state'), /display:\s*flex\s*;/);
    assert.match(blockFor(mainCss, '.empty-state p'), /font-size:\s*var\(--text-sm\)\s*;/);
});
