/**
 * Regression: the shared palette controller (src/js/ui/palette-core.js)
 * toggles `.is-open` on its root whenever the dialog is shown, but the
 * committed palette-core.css had no rule for that state, so the open overlay
 * carried no distinct treatment. The fix gives the open panel a stronger,
 * token-backed border. Scalar text/attribute assertions only -- no DOM
 * construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/palette-core.css', import.meta.url),
    'utf8',
);
const paletteJs = readFileSync(
    new URL('../../src/js/ui/palette-core.js', import.meta.url),
    'utf8',
);

/** Declaration body of an exact selector (brace-balanced). */
function ruleFor(selector) {
    const marker = `${selector} {`;
    const at = css.indexOf(marker);
    assert.notEqual(at, -1, `${selector} must exist in palette-core.css`);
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

test('palette JS toggles .is-open on the root', () => {
    assert.equal(paletteJs.includes("root.classList.add('is-open');"), true);
    assert.equal(paletteJs.includes("root.classList.remove('is-open');"), true);
});

test('is-open panel carries a token-backed border', () => {
    const body = ruleFor('.pcx-palette.is-open .pcx-palette-panel');
    assert.equal(
        body.includes('border-color: var(--border-strong, var(--border));'),
        true,
        'the open panel must use the existing border-strong token',
    );
});

test('hidden-state rule is unchanged', () => {
    const body = ruleFor('.pcx-palette.is-hidden');
    assert.equal(body.includes('display: none;'), true);
});
