/**
 * Regression: the PlexiScribe insert-table size grid emitted by the
 * deferred-loaded dialog module (src/js/plexiscribe/dialogs.js) toggles a
 * concrete `selected` class on each gridcell next to aria-selected. The
 * committed tree had no rule for `.table-grid-cell` / `.table-grid-cell.selected`,
 * so the 20x12 picker rendered as sizeless, unbordered divs with no visual
 * cue for the chosen table size. entry-deferred.css now gives cells a
 * token-backed box and marks the selected range with accent edge / ink.
 * Scalar text/attribute assertions only -- no DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/entry-deferred.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/plexiscribe/dialogs.js');
const variables = read('../../src/css/base/variables.css');

/** Declaration body of an exact `selector { ... }` rule (brace-balanced). */
function ruleFor(selector) {
    const marker = `${selector} {`;
    const at = css.indexOf(marker);
    assert.notEqual(at, -1, `${selector} must exist in entry-deferred.css`);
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

test('the deferred dialog JS emits the selected state class on grid cells', () => {
    assert.equal(js.includes('class="table-grid-cell'), true);
    assert.equal(js.includes('cc.classList.toggle("selected", isSelected)'), true);
    assert.equal(js.includes('aria-selected="'), true);
});

test('entry-deferred.css has token-backed rules for the grid and its selected state', () => {
    const base = ruleFor('.table-grid-cell');
    const selected = ruleFor('.table-grid-cell.selected');
    assert.match(base, /width:\s*var\(--space-md\)\s*;/);
    assert.match(base, /height:\s*var\(--space-md\)\s*;/);
    assert.match(base, /border:\s*1px solid var\(--border\)\s*;/);
    assert.match(base, /background:\s*var\(--bg-tertiary\)\s*;/);
    assert.match(selected, /border-color:\s*var\(--accent\)\s*;/);
    assert.match(selected, /background:\s*var\(--bg-hover\)\s*;/);
    assert.match(selected, /color:\s*var\(--accent-ink\)\s*;/);
});

test('the declarations use existing tokens and the deferred imports are intact', () => {
    for (const token of ['--space-md', '--border', '--bg-tertiary', '--accent', '--bg-hover', '--accent-ink']) {
        assert.match(variables, new RegExp(`${token}\\s*:`), `${token} must be an existing token`);
    }
    for (const p of ['emoji-picker.css', 'context-menu.css', 'modals-deferred.css']) {
        assert.match(css, new RegExp(`@import\\s+'\\./components/${p.replace('.', '\\.')}'`));
    }
});
