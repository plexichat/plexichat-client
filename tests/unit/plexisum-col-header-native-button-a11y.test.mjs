// Accessibility regression (WCAG 4.1.2 / 1.3.1): the PlexiSum column-header
// strip renders real <button> filter controls, but each one was stamped with
// role="columnheader". columnheader is a table-cell role that requires a
// row/grid parent -- the standalone strip has none -- and it overrides the
// native button role, so assistive tech announced an inert table header
// instead of the button that filters the column. The buttons' descriptive
// aria-label already names the action, so the native role is kept.
// Scalar/source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/grid.js', import.meta.url),
    'utf8',
);

function columnHeaderStripBlock() {
    const start = SRC.indexOf('function renderColumnHeaderStrip()');
    assert.notEqual(start, -1, 'renderColumnHeaderStrip() not found');
    const end = SRC.indexOf('function sheetPrefsKey()', start);
    assert.notEqual(end, -1, 'renderColumnHeaderStrip() end anchor not found');
    return SRC.slice(start, end);
}

test('column filter controls keep their native button role', () => {
    const block = columnHeaderStripBlock();
    assert.doesNotMatch(
        block,
        /setAttribute\(\s*['"]role['"]\s*,\s*['"]columnheader['"]\s*\)/,
        'a <button> must not be overridden with the table-only columnheader role',
    );
    assert.match(block, /document\.createElement\('button'\)/,
        'the strip still renders native buttons');
    assert.match(block, /btn\.type = 'button'/, 'buttons keep an explicit type');
});

test('column filter controls stay named and keep their resize affordance', () => {
    const block = columnHeaderStripBlock();
    assert.match(block, /btn\.setAttribute\('aria-label', btn\.title\)/,
        'each filter control keeps its accessible name');
    assert.match(block, /labelResizeGrip\(grip, \{/,
        'the column resize grip keeps its keyboard handler');
});

test('the virtual grid keeps its real table semantics', () => {
    assert.match(SRC, /cell\.setAttribute\('role', 'gridcell'\)/,
        'the accessible grid rows still expose gridcell semantics');
    assert.match(SRC, /header\.setAttribute\('role', 'rowheader'\)/,
        'the accessible grid rows still expose rowheader semantics');
});
