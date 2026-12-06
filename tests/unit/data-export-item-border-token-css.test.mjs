/**
 * Regression: the data-export item border must consume the theme-aware
 * --border token instead of a hard-coded white-alpha hairline fallback.
 *
 * `src/css/features/settings.css` used
 * `border: 1px solid var(--border, rgb(255, 255, 255, 0.08))`. The token is
 * defined in the committed design system (and redefined per theme), so the
 * white fallback is dead code that duplicates --border and would render a
 * wrong neutral hairline if the token were ever unavailable. Using the bare
 * token preserves appearance and keeps the border theme-aware.
 *
 * Scalar/string assertions only: stylesheets are read as text, no DOM is
 * built and no parsed style objects are deep-diffed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const settings = readFileSync(
    new URL('../../src/css/features/settings.css', import.meta.url),
    'utf8',
);
const tokens = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

function ruleBody(css, selector) {
    const at = css.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} rule not found`);
    const open = css.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unterminated rule: ${selector}`);
}

test('.data-export-item border consumes the bare --border token', () => {
    const body = ruleBody(settings, '.data-export-item');
    assert.match(body, /border:\s*1px solid var\(--border\)\s*;/);
    assert.doesNotMatch(body, /border[^;]*rgb\(255 255 255\s*\/\s*0\.08\)/);
    assert.doesNotMatch(body, /border[^;]*rgba\(255,\s*255,\s*255/);
});

test('--border stays defined per theme (theme-aware)', () => {
    const defs = tokens.match(/--border:\s*oklch\(/g) || [];
    assert.ok(defs.length >= 2, `expected >=2 theme-aware --border defs, got ${defs.length}`);
});
