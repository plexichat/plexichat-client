// A11y regression (WCAG 4.1.2 / 2.4.6): PlexiSum's "Column filters" panel
// renders each applied filter as a row with a visible description plus a
// danger "Remove" button. Every row's button announced only the bare word
// "Remove", so a screen-reader user could not tell which filter they were
// deleting. The fix gives the button an aria-label derived from the same
// filterDescription() used for the row text.
// Scalar/source-attribute assertions only -- no DOM construction, no happy-dom,
// no deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/panels-views.js', import.meta.url),
    'utf8',
);

const START = "const remove = document.createElement('button');";
const ANCHOR = "remove.textContent = 'Remove';";
const END = "remove.addEventListener('click'";
const LABEL = "remove.setAttribute('aria-label', `Remove filter ${api.filterDescription(criterion)}`);";

function removeButtonRenderWindow() {
    const i = SRC.indexOf(ANCHOR);
    assert.ok(i >= 0, 'applied-filter Remove button render path is present');
    const start = SRC.lastIndexOf(START, i);
    const end = SRC.indexOf(END, i);
    assert.ok(start >= 0 && end > i, 'filter Remove render window is intact');
    return SRC.slice(start, end);
}

test('applied-filter Remove stays a danger button with intact wiring', () => {
    const win = removeButtonRenderWindow();
    assert.ok(win.includes("remove.type = 'button';"), 'button type is unchanged');
    assert.ok(win.includes("remove.className = 'btn btn-danger btn-sm';"), 'danger styling is unchanged');
    assert.ok(win.includes(ANCHOR), 'visible word "Remove" is preserved');
    assert.ok(SRC.includes('filters.filter((_, i) => i !== index)'), 'remove-by-index wiring is unchanged');
});

test('applied-filter Remove has an accessible name identifying the filter', () => {
    const win = removeButtonRenderWindow();
    assert.ok(win.includes(LABEL), 'button exposes aria-label naming the concrete filter');
    assert.equal((win.match(/setAttribute\('aria-label'/g) || []).length, 1,
        'exactly one aria-label assignment in the Remove render window');
    assert.ok(SRC.indexOf(LABEL) < SRC.indexOf(ANCHOR), 'aria-label is set on the existing render path');
    assert.ok(SRC.includes('label.textContent = api.filterDescription(criterion);'),
        'the same filter description still labels the visible row');
});
