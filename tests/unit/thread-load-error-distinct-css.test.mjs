/**
 * Thread message load-error state — scalar CSS/JS-text assertions only.
 *
 * refreshThreadMessages() (src/js/features/thread.js) painted both failure
 * branches (`res.error` and the thrown-error catch) with the bare `.empty-state`
 * class — the same treatment as "Loading…" and "No messages yet" — so a failed
 * backend looked exactly like a transient or empty pane. Both branches now emit
 * a `.thread-load-error` modifier and channels.css gives it themed error ink,
 * a quiet token-backed error surface and a dashed outline as a non-colour shape
 * cue. The shared empty-state layout and reply-row styling stay untouched.
 * No happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/features/thread.js');
const css = strip(read('../../src/css/features/channels.css'));
const variables = read('../../src/css/base/variables.css');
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

test('both failure branches emit the modifier while loading/empty stay bare', () => {
    const errorLines = js.split('\n').filter((l) => l.includes('Failed to load:'));
    assert.equal(errorLines.length, 2, 'exactly two failure branches render the error copy');
    for (const line of errorLines) {
        assert.match(line, /class="empty-state thread-load-error"/, 'failure branch emits the modifier');
    }
    assert.match(js, /<div class="empty-state"><p>Loading…<\/p><\/div>/, 'loading state stays bare');
    assert.match(js, /<div class="empty-state"><p>No messages yet<\/p><\/div>/, 'empty state stays bare');
    assert.match(js, /escapeHtml\(res\.error\.message\)/, 'API error copy is still escaped');
    assert.match(js, /escapeHtml\(e\.message\)/, 'caught error copy is still escaped');
});

test('the modifier has rules of its own', () => {
    assert.doesNotThrow(() => blockFor(css, '.thread-load-error'));
    assert.doesNotThrow(() => blockFor(css, '.thread-load-error p'));
});

test('the failure state gets themed error ink and a non-colour shape cue', () => {
    const surface = blockFor(css, '.thread-load-error');
    assert.match(surface, /border:\s*1px dashed color-mix\(\s*in srgb,\s*var\(--error\)\s+\d+%,\s*var\(--border\)\s*\)\s*;/, 'themed dashed error border');
    assert.match(surface, /border-radius:\s*var\(--radius\)\s*;/, 'token radius');
    assert.match(surface, /background:\s*color-mix\(\s*in srgb,\s*var\(--error\)\s+\d+%,\s*transparent\s*\)\s*;/, 'quiet error tint');
    assert.match(blockFor(css, '.thread-load-error p'), /color:\s*var\(--error\)\s*;/, 'themed error ink on the message');
});

test('fix uses only theme tokens (no hard-coded colours)', () => {
    const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    for (const sel of ['.thread-load-error', '.thread-load-error p']) {
        assert.doesNotMatch(blockFor(css, sel), noHex, `${sel} must stay theme-aware`);
    }
});

test('referenced tokens exist in the design system', () => {
    for (const token of ['--error', '--border', '--radius']) {
        assert.match(variables, new RegExp(`${token}:`), `${token} must be defined`);
    }
});

test('shared empty-state layout remains intact', () => {
    assert.match(blockFor(mainCss, '.empty-state'), /display:\s*flex\s*;/);
    assert.match(blockFor(mainCss, '.empty-state p'), /font-size:\s*var\(--text-sm\)\s*;/);
});
