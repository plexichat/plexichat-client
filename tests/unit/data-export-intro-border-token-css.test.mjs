/**
 * `.data-export-intro` border token guard.
 *
 * --border is declared on :root and re-declared in every [data-theme] block in
 * base/variables.css, so a `var(--border, rgb(255,255,255,0.08))` fallback in
 * .data-export-intro could never resolve: the token always wins. The white
 * hairline was dead code. Binding the 1px border to the bare token leaves the
 * computed value identical in every theme.
 *
 * Static string/scalar CSS assertions only: stylesheets are read as text; no
 * happy-dom DOM is built and no parsed objects are deep-diffed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../../src/css/features/settings.css');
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
        assert.match(variables.slice(open + 1, close), /--border:\s*oklch\(/, `${theme} must define --border`);
    }
});

test('.data-export-intro binds its 1px border to the bare token', () => {
    const block = blockFor(css, '.data-export-intro');
    assert.match(block, /border:\s*1px solid var\(--border\)\s*;/);
    assert.doesNotMatch(block, /var\(--border\s*,[^)]*rgb\(/);
    assert.doesNotMatch(block, /255,\s*255,\s*255,\s*0\.08/);
});

test('the already-fixed sibling hairline stays on the bare token (exactly one case changed)', () => {
    assert.match(blockFor(css, '.data-export-item'), /border:\s*1px solid var\(--border\)\s*;/);
});
