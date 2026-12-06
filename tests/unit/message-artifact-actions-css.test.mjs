/**
 * Inline artifact action state — scalar CSS / JS-text assertions only.
 *
 * renderInlineArtifactCard() (src/js/artifacts.js) emits
 * `.message-artifact-actions` only when the artifact has a Suite-app target,
 * i.e. a conditional state of the inline card. That wrapper had no cascade
 * rule anywhere in the committed tree. artifacts.css now gives it a
 * token-backed trailing-edge layout rule. No happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(read('../../src/css/features/artifacts.css'));
const js = read('../../src/js/artifacts.js');
const variables = read('../../src/css/base/variables.css');

/** Declaration block of an exact `selector { ... }` rule. */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

test('the app JS emits the conditional action wrapper and its button', () => {
    assert.match(js, /<div class="message-artifact-actions">\$\{actionHtml\}<\/div>/, 'inline card emits the action wrapper');
    assert.match(js, /class="btn btn-primary btn-sm message-artifact-open"/, 'the wrapper holds the primary action button');
    assert.match(js, /\$\{actionHtml \? /, 'wrapper is emitted only when an action exists');
});

test('the action wrapper has its own rule in artifacts.css', () => {
    assert.doesNotThrow(() => blockFor('.message-artifact-actions'));
    const rule = blockFor('.message-artifact-actions');
    assert.match(rule, /margin-left:\s*auto\s*;/, 'action trails the card body');
    assert.match(rule, /padding-left:\s*var\(--space-sm\)\s*;/, 'token-based gap from the body');
    assert.match(rule, /flex-shrink:\s*0\s*;/, 'button keeps its intrinsic width');
});

test('the new rule uses only design tokens (no hard-coded colours)', () => {
    assert.doesNotMatch(blockFor('.message-artifact-actions'), /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/, 'theme-aware rule');
    assert.match(variables, /--space-sm:/, 'spacing token exists in the design system');
});

test('surrounding inline card / already-fixed rules are untouched', () => {
    const card = blockFor('.message-artifact-card');
    assert.match(card, /display:\s*flex\b/, 'card stays a flex row');
    assert.match(card, /align-items:\s*center\b/, 'card keeps vertical centering');
    assert.match(blockFor('.message-artifact-preview-text'), /min-width:\s*0\s*;/, 'ZA213 preview rule intact');
    assert.match(blockFor('.message-artifact-title'), /overflow-wrap:\s*anywhere\s*;/, 'ZA137 title rule intact');
});
