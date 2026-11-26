/**
 * Fenced code-block radius consistency guard.
 *
 * Markdown messages render fenced blocks as
 * `<pre class="md-code-block"><code>...</code></pre>` and inline code as
 * `<code class="md-inline-code">`. The two are siblings produced by the same
 * renderer and sit side by side in the same message text. The block used a
 * magic `border-radius: 6px` — a value that matches no design token and fell
 * awkwardly between the inline chip's 4px and the card scale. Pinning it to
 * the shared `var(--radius-sm)` token (4px) gives the code family one coherent
 * radius and keeps it aligned with the other small surfaces in this sheet.
 *
 * Static CSS assertions only — no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = new URL('../../src/css/features/messages.css', import.meta.url);
const css = fs.readFileSync(CSS, 'utf8');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('fenced code block uses the shared small-radius design token', () => {
    const block = blockFor('.md-code-block');
    assert.match(
        block,
        /border-radius:\s*var\(--radius-sm\)\s*;/,
        'code block radius must use the --radius-sm token, not a magic value',
    );
});

test('fenced code block drops the stray 6px magic radius', () => {
    const block = blockFor('.md-code-block');
    assert.doesNotMatch(block, /border-radius:\s*6px\b/,
        'magic 6px radius is inconsistent with the token-based card scale');
});

test('inline code chip keeps the same shared radius token', () => {
    // Sibling produced by the same markdown renderer; both should share a radius.
    const block = blockFor('.md-inline-code');
    assert.match(block, /border-radius:\s*var\(--radius-sm\)\s*;|border-radius:\s*4px\s*;/,
        'inline code chip should stay on the same 4px radius as the code block');
});

test('code block keeps padding, themed surface and horizontal scroll', () => {
    const block = blockFor('.md-code-block');
    assert.match(block, /padding:\s*[^;]+;/, 'multi-line block must keep its padding');
    assert.match(block, /background:\s*var\(--bg-tertiary\)\s*;/, 'keep themed surface');
    assert.match(block, /overflow-x:\s*auto\s*;/, 'keep horizontal scroll for long lines');
});
