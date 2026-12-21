/**
 * Focused scalar CSS guard for the Plexiscribe table context menu.
 *
 * `.plexiscribe-table-menu` is a fixed floating menu. It used a hard-coded
 * layered box-shadow literal while the design system (src/css/README.md)
 * assigns `--shadow-menu` to menus and the higher `--shadow-pop` to popovers
 * and dialogs. Switching the menu to `--shadow-menu` keeps the elevation
 * order: menus stay below pop surfaces.
 *
 * Plain-text / scalar assertions only - no DOM, no happy-dom deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscribe.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration body of an exact selector (brace-balanced). */
function ruleBody(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced CSS rule: ${selector}`);
}

test('table context menu uses the layered menu elevation token', () => {
    const body = ruleBody('.plexiscribe-table-menu');
    assert.match(body, /position:\s*fixed\s*;/);
    assert.match(body, /z-index:\s*var\(--z-suite-menu\)\s*;/);
    assert.match(body, /box-shadow:\s*var\(--shadow-menu\)\s*;/);
    assert.equal((body.match(/box-shadow\s*:/g) || []).length, 1,
        'one elevation declaration, not a stacked literal');
    assert.doesNotMatch(body, /box-shadow\s*:\s*[^;]*\brgb\(/i,
        'no hard-coded box-shadow literal on the floating menu');
});

test('menu elevation stays below the pop layer', () => {
    const body = ruleBody('.plexiscribe-table-menu');
    assert.doesNotMatch(body, /--shadow-pop/,
        'menus use the lower --shadow-menu layer, not --shadow-pop');
    const vars = readFileSync(
        new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
    assert.match(vars, /--shadow-menu:/);
    assert.match(vars, /--shadow-pop:/);
});
