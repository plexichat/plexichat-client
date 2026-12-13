// Regression: the PlexiStash command buttons (.plexistash-command,
// real <button>s built in stash-home.js and appended several-per-group
// into .plexistash-command-row inside the .plexistash-commandbar
// overflow-x:auto scrollport) had no component :focus-visible rule, so
// keyboard focus drew the global outward outline from base/reset.css
// (2px at a 2px offset, reaching 4px out). The commandbar padding
// (7px/10px; the first group drops its left padding to 0, leaving 10px
// of clearance) clears that reach at the strip's edges, but each row
// packs its buttons at a 3px gap: the next button begins 3px out,
// inside the focused button's outline band (2-4px out), covering the
// outer half of its right arm. The fix draws the same 2px --ring
// marker as an inset shadow inside the button, scoped to the command
// rows so command-styled buttons elsewhere keep the outward ring (the
// composer-tools-left / message-actions treatment for the same packed
// geometry). Scalar CSS-contract check only: read sources as text and
// assert declarations; no happy-dom, no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/suite/plexistash.css');
const reset = read('../../src/css/base/reset.css');
const stashHome = read('../../src/js/suite/apps/plexistash/stash-home.js');
const inputs = read('../../src/css/components/inputs.css');
const suiteShell = read('../../src/css/layout/suite-shell.css');
const plexisum = read('../../src/css/suite/plexisum.css');

/** Declaration body of an exact selector, comments stripped. */
function ruleBody(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp('(^|\\})' + '\\s*' + escaped + '\\s*\\{([\\s\\S]*?)\\}', 'm').exec(plain);
    assert.ok(match, 'expected a ' + selector + ' { ... } rule');
    return match[2];
}

/** Reach (px) of the global reset focus outline: width + offset. */
function globalReach() {
    const m = reset.replace(/\/\*[\s\S]*?\*\//g, '').match(
        /:focus-visible\s*\{\s*outline:\s*([0-9.]+)px solid var\(--ring\);\s*outline-offset:\s*([0-9.]+)px;/,
    );
    assert.ok(m, 'global reset :focus-visible outline anatomy');
    return Number(m[1]) + Number(m[2]);
}

/** First numeric px gap of an exact selector rule. */
function ruleGap(source, selector) {
    const m = ruleBody(source, selector).match(/gap:\s*([0-9.]+)px\s*;/);
    assert.ok(m, 'expected a px gap in ' + selector);
    return Number(m[1]);
}

test('the commandbar is a scrollport holding real command buttons at a 3px gap', () => {
    assert.equal(stashHome.includes('plexistash-command-row'), true,
        'the ribbon rows use .plexistash-command-row');
    assert.equal(stashHome.includes('plexistash-command'), true,
        'commandButton builds .plexistash-command buttons');
    assert.equal(stashHome.includes("commandButton('Folder'"), true,
        'the Create row packs several command buttons');
    assert.equal(stashHome.includes('createRow.append('), true,
        'the Create row appends its buttons into one packed row');
    const reach = globalReach();
    assert.equal(reach, 4, 'global keyboard ring reaches 4px out');
    const gap = ruleGap(css, '.plexistash-command-row');
    assert.equal(gap, 3, 'the command rows pack their buttons 3px apart');
    assert.ok(gap < reach,
        'the neighbour begins inside the focused button outline band');
});

test('premise: only the strip edges clear the outward reach; packed arms do not', () => {
    const reach = globalReach();
    const bar = ruleBody(css, '.plexistash-commandbar');
    assert.equal(/overflow-x:\s*auto\s*;/.test(bar), true,
        'the commandbar is a scrollport that clips arms reaching past its edges');
    const pad = bar.match(/padding:\s*([0-9.]+)px\s+([0-9.]+)px\s*;/);
    assert.ok(pad, 'commandbar padding anatomy');
    assert.ok(Number(pad[1]) >= reach && Number(pad[2]) >= reach,
        'the 7px/10px commandbar padding clears the reach at the strip edges');
    assert.match(ruleBody(css, '.plexistash-command-group:first-child'),
        /padding-left:\s*0\s*;/,
        'the first group drops its own left padding, leaving the 10px bar padding');
});

test('premise: no command-button state carries a box-shadow to clobber', () => {
    for (const sel of ['.plexistash-command', '.plexistash-command:hover',
        '.plexistash-command.is-primary', '.plexistash-command.is-primary:hover']) {
        assert.equal(/box-shadow/.test(ruleBody(css, sel)), false,
            sel + ' is background/ink only, so an inset focus shadow clobbers nothing');
    }
});

test('command-row buttons gain a layout-neutral inset focus-visible ring', () => {
    const focus = ruleBody(css, '.plexistash-command-row .plexistash-command:focus-visible');
    assert.match(focus, /outline:\s*none\s*;/,
        'component outline suppressed so only the inset ring shows in normal themes');
    assert.match(focus, /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'keyboard focus draws the 2px --ring marker inset, inside the button');
    assert.equal(focus.includes('var(--focus-ring)'), false,
        'no outward --focus-ring token is used in the packed rows');
    assert.equal(/(padding|margin|width|height|border|display|position|font-size)\s*:/.test(focus), false,
        'focus rule must not reflow the button');
});

test('audit: neighbouring packed strips meet the reach or already draw inset', () => {
    const reach = globalReach();
    assert.match(ruleBody(inputs, '.composer-tools-left .icon-btn:focus-visible'),
        /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'composer tool buttons already use the inset treatment - unchanged');
    assert.ok(ruleGap(suiteShell, '.suite-ribbon-row') >= reach,
        'suite ribbon row gap meets the reach flush - unchanged');
    assert.ok(ruleGap(plexisum, '.plexisum-ribbon-row') >= reach,
        'PlexiSum ribbon row gap meets the reach flush - unchanged');
});
