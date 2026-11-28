/**
 * `.plexistash-tab` border token guard.
 *
 * --border is declared on :root and re-declared in every [data-theme] block in
 * base/variables.css, so a `var(--border, rgb(255,255,255,0.1))` fallback could
 * never win: the token always resolves. The white hairline was dead code.
 * Binding the tab border to the bare token leaves the computed value identical
 * in every theme. Static string/scalar CSS assertions only; no happy-dom, no
 * DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../../src/css/suite/plexistash.css');
const variables = read('../../src/css/base/variables.css');

const THEMES = ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

function blockFor(src, selector) {
    const plain = src.replace(/\/\*[\s\S]*?\*\//g, '');
    const at = plain.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `missing rule: ${selector}`);
    const open = plain.indexOf('{', at);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced rule: ${selector}`);
    return plain.slice(open + 1, close);
}

test('--border is defined on :root', () => {
    assert.match(variables, /:root\s*\{[\s\S]*?--border:\s*oklch\(/);
});

test('--border is re-declared in every theme, so the white fallback is unreachable', () => {
    for (const theme of THEMES) {
        const at = variables.indexOf(`[data-theme="${theme}"] {`);
        assert.notEqual(at, -1, `missing theme block: ${theme}`);
        const open = variables.indexOf('{', at);
        const close = variables.indexOf('}', open);
        const block = variables.slice(open + 1, close);
        assert.match(block, /--border:\s*oklch\(/, `${theme} must define --border`);
    }
});

test('.plexistash-tab binds its 1px border to the bare token', () => {
    assert.match(blockFor(css, '.plexistash-tab'), /border:\s*1px solid var\(--border\)\s*;/);
});

test('no white-alpha fallback remains on the tab border', () => {
    const block = blockFor(css, '.plexistash-tab');
    assert.doesNotMatch(block, /var\(--border\s*,[^)]*rgb\(/);
    assert.doesNotMatch(block, /255,\s*255,\s*255,\s*0\.1/);
});

test('the sibling dashboard hairline is untouched (exactly one case changed)', () => {
    assert.match(
        blockFor(css, '.plexistash-dashboard'),
        /border-bottom:\s*1px solid var\(--border, rgb\(255, 255, 255, 0\.08\)\)\s*;/,
    );
});
