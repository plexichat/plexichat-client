/**
 * `.glass-border` hairline token guard.
 *
 * The design system defines `--border-subtle` as an alias of the theme-aware
 * `--border` token precisely to replace hard-coded 6-10% white hairlines that
 * were effectively invisible on dark surfaces. The utility `.glass-border`
 * was the last direct `border: 1px solid <literal-white>` duplicate of that
 * hairline; bind it to the token while keeping the 1px solid weight.
 *
 * Static string/scalar CSS assertions only — the stylesheets are read as
 * text, no happy-dom DOM is built and no parsed objects are deep-diffed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

const effects = read('../../src/css/utilities/effects.css');
const variables = read('../../src/css/base/variables.css');

const plain = effects.replace(/\/\*[\s\S]*?\*\//g, '');
const at = plain.indexOf('.glass-border {');
assert.notEqual(at, -1, '.glass-border rule not found');
const open = plain.indexOf('{', at);
const close = plain.indexOf('}', open);
assert.notEqual(close, -1, 'unbalanced .glass-border rule');
const block = plain.slice(open + 1, close);

test('--border-subtle exists as a theme-aware alias of --border', () => {
    assert.match(variables, /--border-subtle:\s*var\(--border\)\s*;/);
});

test('.glass-border uses the shared --border-subtle hairline token', () => {
    assert.match(block, /border:\s*1px solid var\(--border-subtle\)\s*;/);
});

test('.glass-border keeps its hairline weight and drops the literal white', () => {
    assert.match(block, /border:\s*1px solid\b/);
    assert.doesNotMatch(block, /border-color\s*:/);
    assert.doesNotMatch(block, /border[^;]*rgb\(/);
    assert.doesNotMatch(block, /border[^;]*#[0-9a-f]{3,8}\b/i);
});
