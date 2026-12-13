// Regression: the composer tool buttons packed into the
// .composer-tools-left scrollport (real .icon-btn <button>s in app.html:
// attach, emoji/sticker triggers, the fmt-btn formatting toggles) had
// no component :focus-visible rule, so keyboard focus drew the global
// outward outline from base/reset.css (2px at a 2px offset, reaching
// 4px out). The strip's 4px padding gutter (cancelled by margin: -4px)
// clears that reach at the strip's own edges, but the strip packs the
// buttons at a 1px gap: the next button begins 1px out, inside the
// focused button's outline band (which spans 2-4px out), so the right
// arm is covered by the neighbour - and a button scrolled to the
// visible edge has its arm clipped there. The fix draws the same 2px
// --ring marker as an inset shadow inside the button, scoped to the
// scrollport so composer icon buttons elsewhere keep the outward ring
// (the message-actions / ribbon-group treatment for the same packed
// geometry). Scalar CSS-contract check only: read sources as text and
// assert declarations; no happy-dom, no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/inputs.css');
const reset = read('../../src/css/base/reset.css');
const appHtml = read('../../src/app.html');
const messages = read('../../src/css/features/messages.css');
const plexisum = read('../../src/css/suite/plexisum.css');
const suiteShell = read('../../src/css/layout/suite-shell.css');
const emojiPicker = read('../../src/css/components/emoji-picker.css');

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

test('the scrollport holds real .icon-btn buttons at a 1px gap', () => {
    assert.equal(appHtml.includes('class="composer-tools-left"'), true,
        'the strip wraps the composer tool buttons');
    assert.equal(appHtml.includes('class="icon-btn emoji-trigger-btn"'), true,
        'the emoji trigger is an .icon-btn inside the strip');
    assert.equal(appHtml.includes('class="icon-btn fmt-btn"'), true,
        'the formatting toggles are .icon-btn buttons inside the strip');
    const shared = ruleBody(css, '.composer-tools-left,\n.composer-tools-right');
    const gap = Number(shared.match(/gap:\s*([0-9.]+)px\s*;/)[1]);
    assert.equal(gap, 1, 'the strip packs its buttons 1px apart');
    assert.ok(gap < globalReach(),
        'the neighbour begins inside the focused button outline band');
});

test('premise: only the strip edges clear the outward reach; packed arms do not', () => {
    const reach = globalReach();
    assert.equal(reach, 4, 'global keyboard ring reaches 4px out');
    const strip = ruleBody(css, '.composer-tools-left');
    assert.equal(/overflow-x:\s*auto\s*;/.test(strip), true,
        'the strip is a scrollport that clips arms reaching past its edges');
    const pad = Number(strip.match(/padding:\s*([0-9.]+)px\s*;/)[1]);
    assert.equal(pad, 4);
    assert.ok(pad >= reach, 'the 4px gutter clears the reach flush at the strip edges');
    assert.equal(/margin:\s*-4px\s*;/.test(strip), true,
        'the gutter is cancelled by the negative margin');
});

test('premise: no composer icon-button state carries a box-shadow to clobber', () => {
    assert.equal(/box-shadow/.test(ruleBody(css, '.composer .icon-btn')), false,
        'base button is background/border/ink only');
    assert.equal(/box-shadow/.test(ruleBody(css, '.composer .icon-btn:hover')), false,
        'hover is background/ink only');
    assert.equal(/box-shadow/.test(ruleBody(css, '.composer .icon-btn:active')), false,
        'the active cue is a transform only, so an inset focus shadow clobbers nothing');
});

test('scrollport tool buttons gain a layout-neutral inset focus-visible ring', () => {
    const focus = ruleBody(css, '.composer-tools-left .icon-btn:focus-visible');
    assert.match(focus, /outline:\s*none\s*;/,
        'component outline suppressed so only the inset ring shows in normal themes');
    assert.match(focus, /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'keyboard focus draws the 2px --ring marker inset, inside the button');
    assert.equal(focus.includes('var(--focus-ring)'), false,
        'no outward --focus-ring token is used in the packed strip');
    assert.equal(/(padding|margin|width|height|border|display|position|font-size)\s*:/.test(focus), false,
        'focus rule must not reflow the button');
});

test('audit: neighbouring overflow-x strips already fit the reach at their edges', () => {
    assert.match(ruleBody(messages, '.message-actions .icon-btn:focus-visible'),
        /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'message hover-toolbar buttons already use the inset treatment - unchanged');
    assert.match(ruleBody(emojiPicker, '.emoji-tab:focus-visible'),
        /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'emoji category tabs already use the inset treatment - unchanged');
    const plexisumPad = ruleBody(plexisum, '.plexisum-ribbon')
        .match(/padding:\s*([0-9.]+)px\s+([0-9.]+)px\s*;/);
    assert.ok(plexisumPad, 'PlexiSum ribbon strip padding anatomy');
    assert.ok(Number(plexisumPad[2]) >= 4,
        'PlexiSum ribbon horizontal padding clears the .btn ring at the edges');
    const suitePad = ruleBody(suiteShell, '.suite-ribbon')
        .match(/padding:\s*([0-9.]+)px\s+([0-9.]+)px\s*;/);
    assert.ok(suitePad, 'suite ribbon strip padding anatomy');
    assert.ok(Number(suitePad[1]) >= 4 && Number(suitePad[2]) >= 4,
        'suite ribbon padding clears its 2px+2px outline on every side');
});
