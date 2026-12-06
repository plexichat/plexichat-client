/**
 * Inline artifact card head: `renderInlineArtifactCard()` in
 * src/js/artifacts.js emits `.message-artifact-head` containing a fixed 40px
 * `.message-artifact-icon` and a `.message-artifact-body` that carries
 * `flex: 1`. That body flex declaration only works if the head is a flex
 * container; with no rule anywhere in the cascade the icon stacked above the
 * label/title instead of sitting beside it. Assert a token-backed flex row
 * with a shrinkable body plus emission non-vacuity.
 *
 * Scalar CSS/JS text assertions only; no happy-dom DOM construction or diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/artifacts.css', import.meta.url)),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

const JS = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/artifacts.js', import.meta.url)),
    'utf8',
);

const EMITTER = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/modules/messages/message-renderer.js', import.meta.url)),
    'utf8',
);

function blockFor(selector) {
    const marker = `${selector} {`;
    const start = CSS.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = CSS.indexOf('{', start);
    const close = CSS.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return CSS.slice(open + 1, close);
}

test('the artifact card head is emitted by the live renderer', () => {
    assert.match(JS, /class="message-artifact-head"/, 'head wrapper is emitted');
    assert.match(JS, /class="message-artifact-icon"/, 'icon child is emitted');
    assert.match(JS, /class="message-artifact-body"/, 'text body child is emitted');
    assert.match(EMITTER, /renderInlineArtifactCard\(message\)/, 'live renderer mounts the card');
    assert.match(CSS, /\.message-artifact-head\s*\{/, 'emitted class has a CSS rule');
});

test('the head is a token-spaced flex row so the body flex child takes effect', () => {
    const head = blockFor('.message-artifact-head');
    assert.match(head, /display:\s*flex\s*;/, 'icon and body share a flex row');
    assert.match(head, /align-items:\s*center\s*;/, 'icon centres against the text body');
    assert.match(head, /gap:\s*var\(--space-sm\)\s*;/, 'token-backed gap, not a magic length');
    assert.match(head, /min-width:\s*0\s*;/, 'head can shrink in the narrow message column');
    assert.match(head, /flex:\s*1\s*;/, 'head fills the card row');
});

test('the head rule introduces no hardcoded colour', () => {
    const head = blockFor('.message-artifact-head');
    assert.doesNotMatch(head, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\boklch\(/, 'no colour literals');
});
