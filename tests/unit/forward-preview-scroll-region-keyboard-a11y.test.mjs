// A11y: the Forward Message dialog quotes the source message in a
// height-bounded overflow-y:auto scroll viewport (.feature-forward-msg,
// max-height: 8rem) emitted by forward.js. Off-screen quote text is reachable
// only by scrolling, so the container must be keyboard-focusable and expose a
// role/name so assistive tech can identify the scroll region. Scalar/source
// attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/features/forward.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/features/messages.css', import.meta.url);

test('forward quote scroll container is keyboard focusable and named', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    const match = source.match(/<div class="feature-forward-msg"[^>]*>/);
    assert.ok(match, 'the .feature-forward-msg scroll container must be rendered');
    const tag = match[0];
    assert.match(tag, /\btabindex="0"/, 'scroll container must be in the Tab order');
    assert.match(tag, /\brole="region"/, 'scroll container must expose region semantics');
    assert.match(tag, /\baria-label="Forwarded message preview"/, 'scroll container must have an accessible name');
});

test('forward quote remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.feature-forward-msg\s*\{[^}]*max-height:\s*8rem/,
        'the quote must keep its 8rem height cap',
    );
    assert.match(
        css,
        /\.feature-forward-msg\s*\{[^}]*overflow-y:\s*auto/,
        'the quote must keep its overflow-y:auto scroll viewport',
    );
});
