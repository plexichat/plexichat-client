/**
 * Regression: createCommandPalette() passes className 'pcx-command-palette'
 * to the shared dialog service, which appends it to .pcx-dialog on the root.
 * The committed command-palette.css had no rule for that modifier, so the
 * dialog-backed palette kept the quiet edge of a generic dialog instead of
 * reading as the palette surface. The fix gives its panel the same token-backed
 * edge as the shared .pcx-palette-panel. Scalar text/attribute assertions only
 * -- no DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/command-palette.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/ui/command-palette.js');
const variables = read('../../src/css/base/variables.css');

/** Declaration body of an exact `selector { ... }` rule (brace-balanced). */
function ruleFor(selector) {
    const marker = `${selector} {`;
    const at = css.indexOf(marker);
    assert.notEqual(at, -1, `${selector} must exist in command-palette.css`);
    const open = css.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('the dialog-backed palette JS emits the root modifier', () => {
    assert.equal(js.includes("className: 'pcx-command-palette',"), true);
});

test('the command-palette dialog panel has a token-backed edge', () => {
    const body = ruleFor('.pcx-command-palette .pcx-dialog-panel');
    assert.equal(body.includes('border-color: var(--border-strong, var(--border));'), true);
    assert.equal(body.includes('border-radius: var(--sq-lg, var(--radius-lg));'), true);
});

test('the edge tokens are declared and existing palette rules are intact', () => {
    assert.match(variables, /--border-strong\s*:/);
    assert.match(variables, /--sq-lg\s*:/);
    assert.equal(ruleFor('.pcx-command-search').includes('width: 100%;'), true);
});
