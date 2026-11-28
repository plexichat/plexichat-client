/**
 * Inline artifact card cursor affordance — scalar CSS / JS-text assertions only.
 *
 * renderInlineArtifactCard() in src/js/artifacts.js emits the inline chat card
 * as a plain <div class="message-artifact-card">: no role, no tabindex and no
 * click handler. The delegated listener in artifacts.js only reacts to the
 * nested `.message-artifact-open` button. artifacts.css nevertheless gave the
 * whole card `cursor: pointer`, so a non-interactive text row advertised a
 * click it could not perform. The card now uses `cursor: default`; the button
 * keeps the pointer it inherits from the base `.btn` rule. No happy-dom DOM
 * construction or deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(read('../../src/css/features/artifacts.css'));
const js = read('../../src/js/artifacts.js');
const buttonsCss = strip(read('../../src/css/components/buttons.css'));

function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

test('the inline card is emitted as a non-interactive container', () => {
    assert.match(js, /<div class="message-artifact-card message-artifact-preview"/,
        'card is a plain div');
    assert.doesNotMatch(js, /class="message-artifact-card[^"]*"[^>]*role="button"/,
        'card carries no button role');
    assert.match(js, /e\.target\.closest\("\.message-artifact-open"\)/,
        'delegated click handler targets only the nested action button');
    assert.match(js, /class="btn btn-primary btn-sm message-artifact-open"/,
        'the actionable child is a real button');
});

test('the non-interactive card no longer advertises a pointer', () => {
    const card = blockFor('.message-artifact-card');
    assert.match(card, /cursor:\s*default\s*;/, 'card drops the misleading pointer affordance');
    assert.doesNotMatch(card, /cursor:\s*pointer\s*;/, 'no pointer remains on the container');
});

test('the actionable button keeps its pointer affordance', () => {
    const start = buttonsCss.indexOf('.btn {');
    assert.notEqual(start, -1, 'base .btn rule exists');
    const btn = buttonsCss.slice(start, buttonsCss.indexOf('}', start));
    assert.match(btn, /cursor:\s*pointer\s*;/, 'base .btn rule still supplies pointer');
});

test('card design is otherwise untouched', () => {
    const card = blockFor('.message-artifact-card');
    for (const decl of [
        /display:\s*flex\s*;/, /gap:\s*12px\s*;/, /align-items:\s*center\s*;/,
        /padding:\s*12px\s*;/, /background:\s*var\(--bg-secondary\)\s*;/,
        /border:\s*1px solid var\(--border\)\s*;/,
        /border-left:\s*3px solid var\(--accent\)\s*;/,
        /border-radius:\s*var\(--radius-lg\)\s*;/, /margin:\s*4px 0\s*;/,
    ]) {
        assert.match(card, decl, `original declaration retained: ${decl}`);
    }
    assert.doesNotMatch(card, /#[0-9a-fA-F]{3,8}\b|\brgba?\(/, 'no hard-coded colours introduced');
});
