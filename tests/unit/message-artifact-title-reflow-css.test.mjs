/**
 * WCAG 1.4.10 reflow guard for the inline message artifact card title.
 *
 * `renderInlineArtifactCard()` mounts `message.artifact_title` (server-
 * controlled, potentially one unbreakable token) into `.message-artifact-title`
 * inside the `.message-artifact-card` flex row. The title had no line/clip
 * rule, so a long token overflowed the shrinkable body and painted over the
 * trailing "Open in" action and badge row at 320px CSS width (400% zoom).
 * Fix: geometry-only shrink guard on the title. Scalar CSS/JS text assertions
 * only; no happy-dom DOM construction or diff.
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

test('inline card is emitted with a server-controlled title and trailing action', () => {
    assert.match(JS, /class="message-artifact-title">\$\{escapeHtmlText\(title\)\}/,
        'server title is painted into the title node');
    assert.match(JS, /message\.artifact_title/, 'title value comes from the server message');
    assert.match(JS, /class="message-artifact-actions"/, 'trailing action row is a sibling');
    assert.match(JS, /message-artifact-open/, 'Open-in button is the sibling control');
    assert.match(EMITTER, /renderInlineArtifactCard\(message\)/, 'card is mounted by the live renderer');
});

test('card and head keep their flex geometry and shrinkable body', () => {
    assert.match(blockFor('.message-artifact-card'), /display:\s*flex\s*;/, 'card is a flex row');
    const head = blockFor('.message-artifact-head');
    assert.match(head, /display:\s*flex\s*;/, 'icon and body share a flex row');
    assert.match(head, /min-width:\s*0\s*;/, 'head can shrink in the narrow message column');
    const body = blockFor('.message-artifact-body');
    assert.match(body, /min-width:\s*0\s*;/, 'body can shrink below its min-content width');
    assert.match(body, /flex:\s*1\s*;/, 'body still fills the head row');
});

test('title gets a shrink guard so an unbreakable token cannot overflow the row', () => {
    const title = blockFor('.message-artifact-title');
    assert.match(title, /min-width:\s*0\s*;/, 'title box can shrink below its min-content word');
    assert.match(title, /overflow-wrap:\s*anywhere\s*;/, 'long tokens get a wrap opportunity');
});

test('fix is geometry-only and scoped to the inline title', () => {
    const title = blockFor('.message-artifact-title');
    assert.doesNotMatch(title, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\boklch\(/, 'no hard-coded colour');
    for (const decl of [/font-size:\s*var\(--text-sm\)\s*;/, /font-weight:\s*600\s*;/,
                       /color:\s*var\(--text-primary\)\s*;/, /margin-top:\s*2px\s*;/]) {
        assert.match(title, decl, 'original type/ink/spacing declaration retained');
    }
    assert.doesNotMatch(blockFor('.message-artifact-label'), /overflow-wrap|text-overflow/,
        'sibling label is deliberately untouched');
});
