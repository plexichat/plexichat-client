// A11y: the PlexiScript VCS "diff" panels render the unified diff inside a
// <pre class="plexiscript-diff-view">. That element is a real scroll viewport
// (.plexiscript-diff-panel is max-height:70vh; .plexiscript-diff-view is
// overflow:auto), so long diffs are reachable only by scrolling. The <pre> had
// no tab stop, region role or accessible name, so keyboard and AT users could
// neither reach nor identify it. Scalar/source assertions only; no happy-dom
// DOM deep-diff (see scripts/run-node-test.mjs for why that is unsafe).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/plexiscript/vcs-panel.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/features/plexiscript.css', import.meta.url);

async function diffViewBlocks() {
    const source = await readFile(JS_PATH, 'utf8');
    const token = 'var pre = document.createElement("pre");';
    const blocks = [];
    let from = 0;
    while (true) {
        const start = source.indexOf(token, from);
        if (start < 0) break;
        const end = source.indexOf('panel.appendChild(pre);', start);
        assert.ok(end > start, 'diff <pre> block must be bounded');
        const block = source.slice(start, end);
        if (block.includes('plexiscript-diff-view')) blocks.push(block);
        from = end;
    }
    assert.equal(blocks.length, 2, 'both diff panels must render a diff-view <pre>');
    return blocks;
}

test('diff view scroll regions are keyboard focusable and named', async () => {
    const blocks = await diffViewBlocks();
    const names = new Set();
    for (const block of blocks) {
        assert.match(
            block,
            /pre\.className = "plexiscript-diff-view"/,
            'the scroll viewport must keep its class',
        );
        assert.match(
            block,
            /pre\.setAttribute\("tabindex", "0"\)/,
            'scroll container must be in the Tab order',
        );
        assert.match(
            block,
            /pre\.setAttribute\("role", "region"\)/,
            'scroll container must expose region semantics',
        );
        const name = block.match(/pre\.setAttribute\("aria-label", "([^"]+)"\)/);
        assert.ok(name, 'scroll container must have an accessible name');
        names.add(name[1]);
    }
    assert.deepEqual(
        [...names].sort(),
        ['Commit diff', 'Uncommitted changes diff'],
        'each diff panel must expose a distinct accessible name',
    );
});

test('diff view remains a real scroll viewport in a height-bounded panel', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.plexiscript-diff-view\s*\{[^}]*overflow:\s*auto/,
        'the diff view must keep its scroll viewport',
    );
    assert.match(
        css,
        /\.plexiscript-diff-panel\s*\{[^}]*max-height:\s*70vh/,
        'the parent panel must stay height-bounded',
    );
});
