/**
 * Artifacts panel load-error state — scalar CSS/JS-text assertions only.
 *
 * loadArtifacts() (src/js/artifacts.js) painted both failure branches with the
 * bare `.artifacts-empty` class — the same treatment as "Loading artifacts…"
 * and the quiet empty panel — so a failed backend looked exactly like a
 * transient or empty pane. Both branches now emit an `.artifacts-load-error`
 * modifier and artifacts.css gives it themed error ink, a quiet token-backed
 * error surface and a dashed outline as a non-colour shape cue. No happy-dom
 * DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/artifacts.js');
const css = strip(read('../../src/css/features/artifacts.css'));
const variables = read('../../src/css/base/variables.css');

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

test('both failure branches emit the modifier while loading stays bare', () => {
    const errorLines = js.split('\n').filter((l) => l.includes('Failed to load'));
    assert.equal(errorLines.length, 2, 'exactly two failure branches render error copy');
    for (const line of errorLines) {
        assert.match(line, /class="artifacts-empty artifacts-load-error"/, 'failure branch emits the modifier');
    }
    assert.match(js, /<div class="artifacts-empty">Loading artifacts…<\/div>/, 'loading state stays bare');
    assert.match(js, /escapeHtmlText\(result\.error\.message \|\| "error"\)/, 'API error copy is still escaped');
});

test('the modifier has a two-class rule of its own', () => {
    assert.match(css, /\.artifacts-empty\.artifacts-load-error\s*\{/, 'two-class specificity beats the shared rule');
    assert.doesNotThrow(() => blockFor(css, '.artifacts-empty.artifacts-load-error'));
});

test('the failure state gets themed error ink and a non-colour shape cue', () => {
    const rule = blockFor(css, '.artifacts-empty.artifacts-load-error');
    assert.match(rule, /color:\s*var\(--error\)\s*;/, 'themed error ink on the message');
    assert.match(rule, /border:\s*1px dashed color-mix\(\s*in srgb,\s*var\(--error\)\s+\d+%,\s*var\(--border\)\s*\)\s*;/, 'themed dashed error border');
    assert.match(rule, /border-radius:\s*var\(--radius\)\s*;/, 'token radius');
    assert.match(rule, /background:\s*color-mix\(\s*in srgb,\s*var\(--error\)\s+\d+%,\s*transparent\s*\)\s*;/, 'quiet error tint');
});

test('fix uses only theme tokens (no hard-coded colours)', () => {
    const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    assert.doesNotMatch(blockFor(css, '.artifacts-empty.artifacts-load-error'), noHex, 'rule must stay theme-aware');
});

test('referenced tokens exist in the design system', () => {
    for (const token of ['--error', '--border', '--radius']) {
        assert.match(variables, new RegExp(`${token}:`), `${token} must be defined`);
    }
});

test('shared empty-panel layout remains intact', () => {
    assert.match(blockFor(css, '.artifacts-empty'), /display:\s*flex\s*;/);
    assert.match(blockFor(css, '.artifacts-empty'), /color:\s*var\(--color-text-muted, var\(--text-muted\)\)\s*;/);
});
