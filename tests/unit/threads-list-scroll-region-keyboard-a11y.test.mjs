// A11y: the threads pane renders its thread list into #threads-list, a
// height-bounded scroll viewport (.threads-list { flex:1 1 auto; min-height:0;
// overflow-y:auto }) whose rows are windowed through BoundedList: off-screen
// rows are not mounted until the container is scrolled. The container had no
// tabindex, so keyboard users could not scroll it and those rows were
// unreachable; it also exposed no region role/name. Scalar/source attribute
// assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/features/thread.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/features/channels.css', import.meta.url);

test('threads list scroll container is keyboard focusable and named', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    const match = source.match(/<div\b[^>]*\bid="threads-list"[^>]*>/s);
    assert.ok(match, 'the #threads-list scroll container must be rendered');
    const tag = match[0];
    assert.match(tag, /\btabindex="0"/, 'scroll container must be in the Tab order');
    assert.match(tag, /\brole="region"/, 'scroll container must expose region semantics');
    assert.match(tag, /\baria-label="Thread list"/, 'scroll container must have an accessible name');
});

test('threads list remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.threads-list,\s*\.thread-messages\s*\{[^}]*min-height:\s*0[^}]*overflow-y:\s*auto/,
        'the threads list must keep its own height-bounded scroll viewport',
    );
});
