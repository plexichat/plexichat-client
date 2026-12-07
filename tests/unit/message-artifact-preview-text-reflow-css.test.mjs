/**
 * WCAG 1.4.10 reflow guard for the inline artifact preview line.
 *
 * renderInlineArtifactCard() (src/js/artifacts.js) emits the server-controlled
 * preview as `.message-artifact-preview-text`, a flex child of the
 * `.message-artifact-card` row. With the default `min-width: auto` a single
 * unbreakable token pinned the row's min-content width and pushed the trailing
 * badges / "Open in" action out of view at the 320px CSS width produced by
 * 400% zoom. artifacts.css now gives the preview a shrinkable, breakable box
 * and existing secondary-ink tokens. Scalar/attribute assertions only; no
 * happy-dom DOM deep-diff.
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

test('live JS emits the preview line as a child of the inline card row', () => {
    assert.match(js, /class="message-artifact-card message-artifact-preview"/, 'preview card variant is emitted');
    assert.match(js, /class="message-artifact-preview-text">\$\{escapeHtmlText\(preview\)\}/, 'preview text is emitted and escaped');
    assert.match(js, /escapeHtmlText\(preview\)/, 'server-controlled preview stays escaped');
});

test('the preview line can shrink below its min-content token', () => {
    const rule = blockFor('.message-artifact-preview-text');
    assert.match(rule, /min-width:\s*0\s*;/, 'preview flex child can shrink below min-content width');
    assert.match(rule, /overflow-wrap:\s*anywhere\s*;/, 'unbreakable preview token gets a wrap opportunity');
});

test('preview ink uses existing theme tokens', () => {
    const rule = blockFor('.message-artifact-preview-text');
    assert.match(rule, /font-size:\s*var\(--text-xs\)\s*;/, 'existing text-size token');
    assert.match(rule, /color:\s*var\(--text-secondary\)\s*;/, 'existing secondary-ink token');
    for (const token of ['--text-xs', '--text-secondary']) {
        assert.match(variables, new RegExp(`${token}:`), `${token} must exist in the design system`);
    }
});

test('the new rule introduces no hard-coded colours', () => {
    assert.doesNotMatch(blockFor('.message-artifact-preview-text'), /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/, 'rule stays theme-aware');
});

test('the surrounding inline card layout is untouched', () => {
    const card = blockFor('.message-artifact-card');
    assert.match(card, /display:\s*flex\b/, 'card stays a flex row');
    assert.match(card, /align-items:\s*center\b/, 'card keeps vertical centering');
    assert.match(blockFor('.message-artifact-head'), /flex:\s*1\b/, 'head keeps its flex share');
});
