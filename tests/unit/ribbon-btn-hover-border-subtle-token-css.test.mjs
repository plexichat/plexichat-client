/**
 * `.ribbon-btn:hover` hairline token guard.
 *
 * `--border-subtle` is the theme-aware alias of `--border`, introduced to
 * replace hard-coded 6-10% white hairline borders that were effectively
 * invisible on dark surfaces. The ribbon button's hover state still used a
 * hard-coded `border-color: rgb(255, 255, 255, 0.1)`, duplicating that token
 * and staying flat across themes. Bind it to `--border-subtle` while keeping
 * the transparent base border and the 1px hairline weight.
 *
 * Static string/scalar CSS assertions only — no happy-dom DOM is built and
 * no parsed objects are deep-diffed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

const css = read('../../src/css/features/plexiscribe.css');
const variables = read('../../src/css/base/variables.css');

const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
const at = plain.indexOf('.ribbon-btn:hover {');
assert.notEqual(at, -1, '.ribbon-btn:hover rule not found');
const open = plain.indexOf('{', at);
const close = plain.indexOf('}', open);
assert.notEqual(close, -1, 'unbalanced .ribbon-btn:hover rule');
const block = plain.slice(open + 1, close);

test('--border-subtle exists as a theme-aware alias of --border', () => {
    assert.match(variables, /--border-subtle:\s*var\(--border\)\s*;/);
});

test('.ribbon-btn:hover uses the shared --border-subtle hairline token', () => {
    assert.match(block, /border-color:\s*var\(--border-subtle\)\s*;/);
});

test('.ribbon-btn:hover drops the hard-coded white hairline literal', () => {
    assert.doesNotMatch(block, /border-color\s*:\s*rgb\(/i);
    assert.doesNotMatch(block, /border-color\s*:\s*#[0-9a-f]{3,8}\b/i);
});

test('.ribbon-btn keeps its transparent base border and hairline weight', () => {
    const baseAt = plain.indexOf('.ribbon-btn {');
    assert.notEqual(baseAt, -1, '.ribbon-btn base rule not found');
    const baseOpen = plain.indexOf('{', baseAt);
    const baseClose = plain.indexOf('}', baseOpen);
    const base = plain.slice(baseOpen + 1, baseClose);
    assert.match(base, /border:\s*1px solid transparent\s*;/);
});
