/**
 * Guard for the `.plexiscribe-toc` container hairline.
 *
 * `--border-subtle` is defined once in the base theme as an alias of the
 * theme-aware `--border`, and `--border` is redefined by every theme. The
 * `rgb(255 255 255 / 0.1)` fallback on `.plexiscribe-toc` therefore never
 * fired: the token is always defined. Binding the rule to the bare token
 * removes dead code with no visual change.
 *
 * String/scalar assertions only — no DOM, no happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fileURLToPath(new URL('../../src/css/features/plexiscribe.css', import.meta.url));
const VARIABLES = fileURLToPath(new URL('../../src/css/base/variables.css', import.meta.url));
const css = fs.readFileSync(CSS, 'utf8');
const variables = fs.readFileSync(VARIABLES, 'utf8');

function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('--border-subtle is always defined as a theme-aware alias of --border', () => {
    assert.match(variables, /--border-subtle:\s*var\(--border\)\s*;/);
});

test('.plexiscribe-toc border consumes the bare --border-subtle token', () => {
    const block = blockFor('.plexiscribe-toc');
    const border = block.match(/border:\s*1px solid[^;]*;/);
    assert.ok(border, 'expected a 1px solid border declaration on .plexiscribe-toc');
    assert.match(border[0], /border:\s*1px solid var\(--border-subtle\)\s*;/);
    assert.doesNotMatch(border[0], /var\(--border-subtle\s*,/, 'no dead white-alpha fallback');
    assert.doesNotMatch(border[0], /rgb\(/, 'no hardcoded color remains on the border');
});
