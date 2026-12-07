/**
 * Artifact message row state — scalar CSS / JS-text assertions only.
 *
 * createMessageHTML() in message-renderer.js emits
 * `<div class="message message-artifact...">` when the message carries the
 * artifact state (ArtifactsPane.isArtifactMessage()). The committed messages.css
 * had no `.message-artifact` rule, so the row fell back to the transparent
 * `.message` background and the artifact state had no row-level treatment.
 * messages.css now scopes a single token-backed background to that state.
 * No happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => new URL(p, import.meta.url);
const css = readFileSync(read('../../src/css/features/messages.css'), 'utf8');
const js = readFileSync(read('../../src/js/modules/messages/message-renderer.js'), 'utf8');
const variables = readFileSync(read('../../src/css/base/variables.css'), 'utf8');
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block of an exact `selector { ... }` rule. */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return plain.slice(open + 1, close);
}

test('the app JS emits the artifact state modifier on the message row', () => {
    assert.match(js, /class="message message-artifact/, 'row carries the message-artifact state class');
    assert.match(js, /ArtifactsPane\.isArtifactMessage\(message\)/, 'class is gated on the artifact state');
});

test('the artifact row state has its own token-backed rule in messages.css', () => {
    const rule = blockFor('.message-artifact');
    assert.match(rule, /background:\s*var\(--surface-selected\)\s*;/, 'state uses the selected-surface token');
    assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/, 'theme-aware rule');
    assert.match(variables, /--surface-selected:/, 'selected-surface token exists in the design system');
});

test('surrounding message state rules are untouched', () => {
    const mention = blockFor('.message.has-mention');
    assert.match(mention, /box-shadow:\s*inset 2px 0 0 var\(--accent\)\s*;/, 'mention state rule intact');
    assert.match(blockFor('.message:hover'), /background:\s*var\(--surface-hover\)\s*;/, 'hover state rule intact');
    assert.match(blockFor('.message:focus-visible'), /outline:\s*2px solid var\(--accent\)\s*;/, 'focus state rule intact');
});
