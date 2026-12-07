// Regression: the PlexiSum formula autocomplete computed aria-activedescendant
// from the active index and wrote it onto the input even when no option for that
// index was rendered (or the row had been detached). Assistive tech then tracked
// a phantom option id. The id must come from an option in the current DOM, and
// every active/close path must clear it when no such option exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { syncFormulaActiveDescendant } from '../../src/js/suite/apps/plexisum/workspace/formula-activedescendant.js';

function stubInput() {
    const attrs = new Map();
    return {
        attrs,
        setAttribute(name, value) { attrs.set(name, String(value)); },
        removeAttribute(name) { attrs.delete(name); },
        getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
        hasAttribute(name) { return attrs.has(name); },
    };
}

function stubList(ids) {
    const options = ids.map((id) => ({ id }));
    return {
        querySelectorAll(selector) {
            assert.equal(selector, '[role="option"]');
            return options;
        },
    };
}

test('points aria-activedescendant at the option rendered at the active index', () => {
    const input = stubInput();
    const list = stubList([
        'plexisum-formula-suggest-0',
        'plexisum-formula-suggest-1',
        'plexisum-formula-suggest-2',
    ]);
    assert.equal(syncFormulaActiveDescendant(input, list, 0), 'plexisum-formula-suggest-0');
    assert.equal(input.getAttribute('aria-activedescendant'), 'plexisum-formula-suggest-0');
    assert.equal(syncFormulaActiveDescendant(input, list, 2), 'plexisum-formula-suggest-2');
    assert.equal(input.getAttribute('aria-activedescendant'), 'plexisum-formula-suggest-2',
        'active changes track the rendered row');
});

test('clears the id when filtering leaves no option at the active index', () => {
    const input = stubInput();
    assert.equal(syncFormulaActiveDescendant(input, stubList(['plexisum-formula-suggest-0', 'plexisum-formula-suggest-1']), 1),
        'plexisum-formula-suggest-1');
    // A narrower query re-rendered a single row; index 1 no longer exists.
    assert.equal(syncFormulaActiveDescendant(input, stubList(['plexisum-formula-suggest-0']), 1), null);
    assert.equal(input.hasAttribute('aria-activedescendant'), false,
        'no stale id survives a filtered list');
});

test('clears the id when the listbox renders no option at the active index', () => {
    const input = stubInput();
    input.setAttribute('aria-activedescendant', 'plexisum-formula-suggest-0');
    assert.equal(syncFormulaActiveDescendant(input, stubList([]), 0), null);
    assert.equal(input.hasAttribute('aria-activedescendant'), false,
        'a non-rendered option id is never announced');
});

test('clears the id when the popup has no listbox', () => {
    const input = stubInput();
    input.setAttribute('aria-activedescendant', 'plexisum-formula-suggest-0');
    assert.equal(syncFormulaActiveDescendant(input, null, 0), null);
    assert.equal(input.hasAttribute('aria-activedescendant'), false,
        'closing the popup never leaves an active descendant behind');
});

test('tolerates a missing input and a non-finite index', () => {
    assert.equal(syncFormulaActiveDescendant(null, stubList(['plexisum-formula-suggest-0']), 0), null);
    const input = stubInput();
    assert.equal(syncFormulaActiveDescendant(input, stubList(['plexisum-formula-suggest-0', 'plexisum-formula-suggest-1']), NaN),
        'plexisum-formula-suggest-0');
});

test('both formula autocomplete active paths resolve ids from the rendered DOM', async () => {
    const src = await readFile(new URL('../../src/js/suite/apps/plexisum/workspace/editing.js', import.meta.url), 'utf8');
    assert.equal(/setAttribute\('aria-activedescendant',\s*`?plexisum-formula-suggest/.test(src), false,
        'no active path synthesizes an id from an index');
    assert.equal(src.includes('syncFormulaActiveDescendant(input, list, 0);'), true,
        'the open path resolves the id from the rendered listbox');
    assert.equal(src.includes('syncFormulaActiveDescendant(input, suggestState.element, suggestState.active);'), true,
        'the arrow-key path resolves the id from the rendered listbox');
});
