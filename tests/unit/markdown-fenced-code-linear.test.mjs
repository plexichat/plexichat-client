// Regression: renderMarkdown() pulled fenced code blocks out with the global
// /```(?:[a-zA-Z0-9_+-]+)?\n?([\s\S]*?)```/g pass. On an unterminated fence
// followed by a long alphanumeric run that is quadratic: the greedy language
// token consumes the run, the lazy body scans the whole remainder for a
// closing fence, and the engine repeats that scan for every length the token
// can backtrack to (128k chars took ~7.8s of main-thread CPU, freezing the
// message list). findFencedCodeBlocks() now walks the string with forward-only
// indexOf scans that resume after each match, keeping the pass linear.
//
// The first test pins the scanner against the exact legacy pattern so the
// rewrite cannot silently change what counts as a code block; the timing test
// is non-vacuous because the legacy pass blew way past its bound.

/* global process */

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;
window.sanitizeUrl = sanitize.sanitizeUrl;
window.sanitizeCssColor = sanitize.sanitizeCssColor;

const { clearMarkdownCache, findFencedCodeBlocks, renderMarkdown } = await import('../../src/js/ui/markdown.js');

function elapsedMs(fn) {
    const start = process.hrtime.bigint();
    fn();
    return Number(process.hrtime.bigint() - start) / 1e6;
}

// The exact pattern the scanner replaced, kept as the parity oracle.
const LEGACY_FENCE = /```(?:[a-zA-Z0-9_+-]+)?\n?([\s\S]*?)```/g;
function legacyFences(src) {
    return [...src.matchAll(LEGACY_FENCE)].map((m) => {
        const end = m.index + m[0].length;
        return { start: m.index, contentStart: end - 3 - m[1].length, contentEnd: end - 3, end };
    });
}

function lcg(seed) {
    let s = seed >>> 0;
    return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

test('fenced-code scanner matches the legacy regex on tricky markup', () => {
    const corpus = [
        '', '```', '````', '`````', '``````',
        '```js\ncode```', '```abc```', '```\n```', '```a\nb```',
        '```a```b```', 'x ```js\nA``` y ```B``` z', '```a ``` b ```',
        '``` ```', '```\n```\n```', 'a```b```c```d```e', '```a',
        '\n```a\nb```\n', '```a````', '```a``', '```a```\n```b```',
        '```' + 'a'.repeat(100),
    ];
    const alphabet = ['`', '`', '`', 'a', '\n', ' ', 'j', '-', '+', '_', 'x', '1'];
    const rand = lcg(12345);
    for (let t = 0; t < 5000; t++) {
        const len = Math.floor(rand() * 24);
        let src = '';
        for (let k = 0; k < len; k++) src += alphabet[Math.floor(rand() * alphabet.length)];
        corpus.push(src);
    }
    for (const src of corpus) {
        assert.deepEqual(
            findFencedCodeBlocks(src),
            legacyFences(src),
            `scanner diverged from the legacy pattern on ${JSON.stringify(src)}`,
        );
    }
});

test('renderMarkdown stays linear on an unterminated fence with a long alphanumeric run', () => {
    // Warm up the JIT so the first measurement is not the compile pass.
    renderMarkdown('```' + 'a'.repeat(2000));

    // The legacy pass measured ~0.4s at 32k and ~7.8s at 128k; the scanner
    // does 128k in tens of milliseconds. An absolute bound is therefore a
    // robust, non-vacuous probe. clearMarkdownCache() keeps the memo from
    // turning the second render into a cache hit.
    for (const n of [32000, 128000]) {
        const input = '```' + 'a'.repeat(n);
        clearMarkdownCache();
        const ms = elapsedMs(() => renderMarkdown(input));
        assert.ok(
            ms < 1000,
            `renderMarkdown on ${input.length} chars of an unterminated fence took ${ms.toFixed(0)}ms (expected < 1000ms)`,
        );
    }
});

test('fenced code blocks still render and unclosed fences stay inert text', () => {
    const html = renderMarkdown('a ```js\nconst x = 1;\n``` b ```\nB\n``` c');
    assert.match(html, /<pre class="md-code-block" tabindex="0"><code>const x = 1;<\/code><\/pre>/);
    assert.match(html, /<pre class="md-code-block" tabindex="0"><code>B<\/code><\/pre>/);

    const unclosed = renderMarkdown('```js\nconst x = 1;');
    assert.doesNotMatch(unclosed, /<pre/);
    assert.match(unclosed, /const x = 1;/);
});
