// A11y: the PlexiScript run-panel terminal output
// (src/js/plexiscript/lifecycle.js) renders logged lines into
// `.plexiscript-terminal-out`, a height-bounded overflow-y:auto scroll
// viewport whose line divs are inert text written with textContent. With no
// tab stop, region role or accessible name, keyboard and AT users could not
// reach, scroll or identify off-screen output. Scalar/source assertions only;
// no happy-dom DOM deep-diff (see scripts/run-node-test.mjs for why that is
// unsafe here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/plexiscript/lifecycle.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/features/plexiscript.css', import.meta.url);

function terminalOutTag(source) {
    const tag = source.match(/<div class="plexiscript-terminal-out"[^>]*>/);
    assert.ok(tag, 'terminal output scroll container must be rendered');
    return tag[0];
}

test('terminal output scroll region is keyboard focusable and named', async () => {
    const tag = terminalOutTag(await readFile(JS_PATH, 'utf8'));
    assert.match(tag, /class="plexiscript-terminal-out"/, 'viewport must keep its class');
    assert.match(tag, /tabindex="0"/, 'scroll container must be in the Tab order');
    assert.match(tag, /role="region"/, 'scroll container must expose region semantics');
    assert.match(tag, /aria-label="Terminal output"/, 'scroll container must have an accessible name');
});

test('terminal output remains a real scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.plexiscript-terminal-out\s*\{[^}]*overflow-y:\s*auto/,
        'terminal output must keep its overflow-y:auto scroll viewport',
    );
});
