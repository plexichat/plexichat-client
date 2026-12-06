/**
 * `.message-avatar` inset hairline token guard.
 *
 * --border-subtle is the theme-aware alias of --border, introduced to replace
 * hard-coded 6-10% white hairlines that stayed flat across themes. The squircle
 * message avatar in features/messages.css (the effective rule; the earlier
 * components/avatars.css copy is overridden) still carried a bare
 * `inset 0 0 0 1px rgb(255, 255, 255, 0.06)` duplicate. Bind it to the shared
 * token while keeping the literal as fallback: the fallback preserves the exact
 * original appearance where no token is defined, and the token makes it
 * theme-aware wherever the design system is present.
 *
 * Static string/scalar CSS assertions only — stylesheets are read as text; no
 * happy-dom DOM is built and no parsed objects are deep-diffed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../../src/css/features/messages.css');
const variables = read('../../src/css/base/variables.css');

const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
const at = plain.indexOf('.message-avatar {');
assert.notEqual(at, -1, '.message-avatar rule not found');
const open = plain.indexOf('{', at);
const close = plain.indexOf('}', open);
assert.notEqual(close, -1, 'unbalanced .message-avatar rule');
const block = plain.slice(open + 1, close);

test('--border-subtle exists as a theme-aware alias of --border', () => {
    assert.match(variables, /--border-subtle:\s*var\(--border\)\s*;/);
});

test('.message-avatar inset hairline consumes --border-subtle with its literal fallback', () => {
    assert.match(
        block,
        /box-shadow:\s*inset 0 0 0 1px var\(--border-subtle,\s*rgb\(255,\s*255,\s*255,\s*0\.06\)\)\s*;/,
    );
});

test('.message-avatar keeps the 1px inset hairline weight and the original literal only as fallback', () => {
    assert.match(block, /box-shadow:\s*inset 0 0 0 1px\b/);
    assert.doesNotMatch(block, /box-shadow:\s*inset 0 0 0 1px rgb\(/);
    assert.equal((block.match(/rgb\(255,\s*255,\s*255,\s*0\.06\)/g) || []).length, 1);
});
