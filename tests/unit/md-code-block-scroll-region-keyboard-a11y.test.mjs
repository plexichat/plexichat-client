// A11y: fenced markdown code blocks render as
// `<pre class="md-code-block"><code>...</code></pre>` and the block is a real
// horizontal scroll viewport (overflow-x:auto on the <pre>, white-space:pre
// on the <code>). Off-screen code is reachable only by scrolling, so the
// viewport must be keyboard-focusable (tabindex="0"). Scalar/source
// assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/ui/markdown.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/features/messages.css', import.meta.url);

function codeBlockTag(source) {
    const m = source.match(/<pre\b[^>]*\bclass="md-code-block"[^>]*>/);
    assert.ok(m, 'the fenced code block <pre> must be rendered by markdown.js');
    return m[0];
}

test('fenced code block scroll viewport is keyboard focusable (markdown.js)', async () => {
    const tag = codeBlockTag(await readFile(JS_PATH, 'utf8'));
    assert.match(tag, /tabindex="0"/, 'code block scroll viewport must be in the Tab order');
});

test('fenced code block keeps its <code> child and markup shape', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    assert.match(source, /<pre class="md-code-block" tabindex="0"><code>/,
        'the <code> child and block markup shape must be preserved');
});

test('fenced code block remains a real horizontal scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(css, /\.md-code-block\s*\{[^}]*overflow-x:\s*auto/,
        'must keep overflow-x:auto on the block');
    assert.match(css, /\.md-code-block code\s*\{[^}]*white-space:\s*pre/,
        'must keep white-space:pre on the code child');
});
