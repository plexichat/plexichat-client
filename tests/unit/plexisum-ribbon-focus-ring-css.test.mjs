// Regression: PlexiSum workbook-ribbon buttons are real <button class="btn">
// elements (surface.js groups them into .plexisum-ribbon-group sections
// inside the .plexisum-ribbon strip). Their :focus-visible ring is the
// outward --focus-ring shadow from buttons.css, reaching 4px out. The
// strip is an overflow-x:auto scrollport that had 0 horizontal padding
// and the first group has padding-left: 0, so the first button (Import
// CSV) sat flush at the clip edge and its left arm was clipped whole.
// The fix is the suite-ribbon treatment for the same geometry: give
// the strip 4px of horizontal padding so the arm lands flush inside
// the clip edge, keeping the 6px vertical padding that already cleared
// the reach. Scalar CSS-contract check only: read sources as text and
// assert declarations; no happy-dom, no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/suite/plexisum.css');
const buttons = read('../../src/css/components/buttons.css');
const vars = read('../../src/css/base/variables.css');
const surface = read('../../src/js/suite/apps/plexisum/workspace/surface.js');

/** Declaration body of an exact selector, comments stripped. */
function ruleBody(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp('(^|\\})' + '\\s*' + escaped + '\\s*\\{([\\s\\S]*?)\\}', 'm').exec(plain);
    assert.ok(match, 'expected a ' + selector + ' { ... } rule');
    return match[2];
}

test('ribbon buttons are .btn buttons grouped into the scrollport strip', () => {
    assert.equal(surface.includes("ribbon.className = 'plexisum-ribbon';"), true,
        'the strip is built as .plexisum-ribbon');
    assert.equal(surface.includes("csvImport.className = 'btn btn-secondary btn-sm';"), true,
        'the first ribbon button carries the .btn focus treatment');
    assert.match(surface, /label: 'File',\s*\n\s*buttons: \[csvImport,/,
        'Import CSV is the first button of the first group, at the strip edge');
});

test('premise: the .btn ring reaches 4px out and the strip clips overflow', () => {
    const token = vars.match(/--focus-ring:\s*0 0 0 2px var\(--bg-primary\), 0 0 0 ([0-9.]+)px var\(--ring\)/);
    assert.ok(token, 'outward --focus-ring token anatomy');
    assert.equal(Number(token[1]), 4, 'global keyboard ring reaches 4px out');
    assert.match(ruleBody(buttons, '.btn:focus-visible'),
        /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'ribbon buttons draw the outward token ring');
    const strip = ruleBody(css, '.plexisum-ribbon');
    assert.equal(/overflow-x:\s*auto\s*;/.test(strip), true,
        'the strip is a scrollport that clips arms reaching past its edges');
    const firstGroup = ruleBody(css, '.plexisum-ribbon-group:first-child');
    assert.match(firstGroup, /padding-left:\s*0\s*;/,
        'the first group adds no left inset, so strip padding is the only clearance');
});

test('the strip padding now clears the outward ring on every side', () => {
    const strip = ruleBody(css, '.plexisum-ribbon');
    const pad = strip.match(/padding:\s*([0-9.]+)px\s+([0-9.]+)px\s*;/);
    assert.ok(pad, 'strip padding anatomy');
    assert.equal(Number(pad[1]), 6, 'vertical padding clears the 4px reach');
    assert.ok(Number(pad[1]) >= 4, 'top/bottom arms fit inside the clip edge');
    assert.equal(Number(pad[2]), 4, 'horizontal padding is the ring reach');
    assert.ok(Number(pad[2]) >= 4,
        'first button left arm lands flush inside the clip edge instead of clipped whole');
    const group = ruleBody(css, '.plexisum-ribbon-group');
    assert.match(group, /padding:\s*0 12px\s*;/,
        'group padding unchanged: the last button keeps 12px of right clearance');
    const row = ruleBody(css, '.plexisum-ribbon-row');
    assert.match(row, /gap:\s*4px\s*;/,
        'row gap unchanged: interior side arms reach flush to the neighbour edge');
});
