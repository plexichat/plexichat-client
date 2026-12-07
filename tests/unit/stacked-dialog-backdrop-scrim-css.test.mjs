/**
 * Regression: every .pcx-dialog renders its own full-viewport backdrop at
 * rgb(0 0 0 / 0.55) with a 4px blur. When a second dialog opens on top, both
 * backdrops painted, so the page behind the stack was darkened twice
 * (measured ~52/52/52 on white instead of ~115/115/115) and the covered dialog
 * was blurred twice. The covered dialog is inert and marked
 * data-pcx-ancestor-hidden by ui/dialog-stack.js, so its backdrop only needs
 * to stay a click target: no scrim, no blur. The top dialog's backdrop is the
 * single scrim for the whole stack.
 *
 * Scalar CSS/attribute assertions only -- no DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/modals.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/ui/dialog-stack.js');

/** Declaration body of an exact `selector { ... }` rule (brace-balanced). */
function ruleFor(selector) {
    const marker = `${selector} {`;
    const at = css.indexOf(marker);
    assert.notEqual(at, -1, `${selector} must exist in modals.css`);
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

test('a single dialog still paints the full-viewport scrim', () => {
    const body = ruleFor('.pcx-dialog-backdrop');
    assert.match(body, /background:\s*rgb\(0,\s*0,\s*0,\s*0\.55\);/);
    assert.match(body, /(?<!-webkit-)backdrop-filter:\s*blur\(4px\);/);
    assert.match(body, /-webkit-backdrop-filter:\s*blur\(4px\);/);
});

test('a covered dialog keeps its backdrop as a click target without a second scrim', () => {
    const body = ruleFor(".pcx-dialog[data-pcx-ancestor-hidden='true'] .pcx-dialog-backdrop");
    assert.match(body, /background:\s*transparent;/);
    assert.match(body, /(?<!-webkit-)backdrop-filter:\s*none;/);
    assert.match(body, /-webkit-backdrop-filter:\s*none;/);
    assert.doesNotMatch(body, /pointer-events:\s*none;/);
    assert.doesNotMatch(body, /display:\s*none;/);
});

test('dialog-stack marks the covered dialog and clears it when the child closes', () => {
    assert.match(js, /dataset\.pcxAncestorHidden = 'true';/);
    assert.match(js, /delete dialog\.element\.dataset\.pcxAncestorHidden;/);
});
