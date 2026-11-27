/**
 * Thread detail reply rows: `refreshThreadMessages()` in thread.js emits
 * `.thread-msg` with `.thread-msg-author`, `.thread-msg-content` and
 * `.thread-msg-time` children. None of those classes had a rule anywhere in
 * the committed cascade (only the thread-list `.thread-row` did), so replies
 * rendered as bare block boxes with author/body/time running together.
 * The fix gives them a token-spaced column with themed ink and safe wrapping.
 * Scalar CSS/JS text assertions only; no happy-dom DOM construction or diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/channels.css', import.meta.url)),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');
const THREAD = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/features/thread.js', import.meta.url)),
    'utf8',
);

/** Declaration body of the first rule whose selector text starts with `needle`. */
function blockStartingWith(needle) {
    const start = CSS.indexOf(needle);
    assert.notEqual(start, -1, `missing CSS rule starting with: ${needle}`);
    const open = CSS.indexOf('{', start);
    const close = CSS.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${needle}`);
    return CSS.slice(open + 1, close);
}

test('thread detail emits all four reply-row classes (non-vacuity)', () => {
    for (const token of ['thread-msg', 'thread-msg-author', 'thread-msg-content', 'thread-msg-time']) {
        assert.match(THREAD, new RegExp(`class="${token}"`), `${token} emitted by detail markup`);
        assert.match(CSS, new RegExp(`\\.${token}\\s*\\{`), `${token} must have a CSS rule`);
    }
});

test('reply rows are a token-backed column', () => {
    const rule = blockStartingWith('.thread-msg');
    assert.match(rule, /display:\s*flex\s*;/, 'author/body/time share a column');
    assert.match(rule, /flex-direction:\s*column\s*;/, 'vertical stack');
    assert.match(rule, /gap:\s*var\(--space-3xs\)\s*;/, 'token-spaced gap');
    assert.match(rule, /padding:\s*var\(--space-sm\)\s+var\(--space-md\)\s*;/, 'token-backed padding');
    assert.match(rule, /border-radius:\s*var\(--radius-sm\)\s*;/, 'token-backed radius');
    assert.match(rule, /font-size:\s*var\(--text-sm\)\s*;/, 'themed type scale');
    assert.match(rule, /line-height:\s*var\(--leading-normal\)\s*;/, 'themed leading');
});

test('reply author/body/time use themed ink and wrap long content', () => {
    const author = blockStartingWith('.thread-msg-author');
    assert.match(author, /color:\s*var\(--text-primary\)\s*;/, 'themed author ink');
    assert.match(author, /font-weight:\s*var\(--weight-semibold\)\s*;/, 'author set apart from body');
    assert.match(author, /overflow-wrap:\s*anywhere\s*;/, 'long author names wrap');
    const body = blockStartingWith('.thread-msg-content');
    assert.match(body, /margin:\s*0\s*;/, 'no UA paragraph margins');
    assert.match(body, /color:\s*var\(--text-secondary\)\s*;/, 'themed body ink');
    assert.match(body, /overflow-wrap:\s*anywhere\s*;/, 'unbreakable reply tokens wrap');
    const time = blockStartingWith('.thread-msg-time');
    assert.match(time, /color:\s*var\(--text-muted\)\s*;/, 'muted timestamp');
    assert.match(time, /font-size:\s*var\(--text-xs\)\s*;/, 'themed meta scale');
});

test('reply row styles stay theme-aware', () => {
    const section = CSS.slice(CSS.indexOf('.thread-msg {'));
    assert.doesNotMatch(section, /#[0-9a-fA-F]{3,8}\b/, 'no hard-coded colours');
});
