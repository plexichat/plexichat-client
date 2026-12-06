// A11y: the "Message Read By" dialog's #readers-list-content.readers-list is
// the height-bounded overflow-y:auto scroll viewport for the readers list
// (max-height:350px). Off-screen readers are reachable only by scrolling, so
// the container must be keyboard-focusable and expose a role/name so assistive
// tech can identify it. It is rendered in app.html and recreated in
// message-ui.js's showReadersList() fallback; both must carry the attributes.
// Scalar/source assertions only; no happy-dom DOM deep-diff (see
// scripts/run-node-test.mjs for why that is unsafe here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const HTML_PATH = new URL('../../src/app.html', import.meta.url);
const JS_PATH = new URL('../../src/js/modules/messages/message-ui.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/features/messages.css', import.meta.url);

function htmlTag(source) {
    const m = source.match(/<div\b[^>]*\bid="readers-list-content"[^>]*>/s);
    assert.ok(m, 'the #readers-list-content scroll container must be rendered in app.html');
    return m[0];
}

function jsTag(source) {
    const m = source.match(/<div\b[^>]*\bclass="readers-list"[^>]*\bid="readers-list-content"[^>]*>/s);
    assert.ok(m, 'the readers-list scroll container must be rendered in message-ui.js');
    return m[0];
}

function assertA11y(tag, where) {
    assert.match(tag, /tabindex="0"/, where + ': scroll container must be in the Tab order');
    assert.match(tag, /role="region"/, where + ': scroll container must expose region semantics');
    assert.match(tag, /aria-label="Message readers"/, where + ': scroll container must have an accessible name');
}

test('readers list scroll region is keyboard focusable and named (app.html)', async () => {
    assertA11y(htmlTag(await readFile(HTML_PATH, 'utf8')), 'app.html');
});

test('readers list scroll region is keyboard focusable and named (message-ui.js)', async () => {
    assertA11y(jsTag(await readFile(JS_PATH, 'utf8')), 'message-ui.js');
});

test('readers list remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.readers-list\s*\{[^}]*max-height:\s*350px/,
        'readers list must keep its 350px height cap',
    );
    assert.match(
        css,
        /\.readers-list\s*\{[^}]*overflow-y:\s*auto/,
        'readers list must keep its overflow-y:auto scroll viewport',
    );
});
