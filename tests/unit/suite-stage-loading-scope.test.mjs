/**
 * The suite stage loading scrim is absolutely positioned with `inset: 0`.
 * `.suite-stage` was not a containing block, so the scrim resolved against
 * `.suite-frame` and covered the suite top bar and ribbon (header controls),
 * not just the stage. It was also shown on a synchronous navigation with no
 * completion path, so it stayed mounted for the rest of the session.
 *
 * Scalar CSS/text assertions only: parse the two rules and the two shell
 * functions as strings.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');

const CSS = read('src/css/layout/suite-shell.css');
const SHELL = read('src/js/suite/shell.js');

/** Body of the balanced `{ ... }` block whose opening brace follows `from`. */
function blockBody(source, from) {
    const open = source.indexOf('{', from);
    assert.notEqual(open, -1, 'expected an opening brace');
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail('unterminated block');
}

function ruleBody(selector) {
    const at = CSS.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `expected a \`${selector}\` rule`);
    return blockBody(CSS, at);
}

function sliceBetween(startMarker, endMarker) {
    const start = SHELL.indexOf(startMarker);
    assert.notEqual(start, -1, `expected ${startMarker}`);
    const end = SHELL.indexOf(endMarker, start);
    assert.notEqual(end, -1, `expected ${endMarker} after ${startMarker}`);
    return SHELL.slice(start, end);
}

test('the defect is real: the scrim is absolute and fills its containing block', () => {
    const loading = ruleBody('.suite-stage-loading');
    assert.match(loading, /position:\s*absolute\s*;/, 'the scrim is absolutely positioned');
    assert.match(loading, /inset:\s*0\s*;/, 'the scrim stretches to all edges');
});

test('the stage establishes the containing block for its loading scrim', () => {
    assert.match(ruleBody('.suite-stage'), /position:\s*relative\s*;/,
        '.suite-stage must be positioned so the scrim cannot cover the top bar');
});

test('the context-edit scrim is shown before the navigation that clears it', () => {
    const editor = sliceBetween('function wireContextRestoreEditor()', 'async function boot()');
    const show = editor.indexOf("setStageLoading(document.getElementById('suite-stage'), true");
    const navigate = editor.indexOf("dispatchEvent(new Event('suitenavigate'))");
    assert.notEqual(show, -1, 'the editor shows the stage scrim');
    assert.notEqual(navigate, -1, 'the editor dispatches the navigation event');
    assert.ok(show < navigate, 'the scrim must be shown before the route sync runs');
});

test('the route sync clears the stage scrim so it cannot linger', () => {
    const sync = sliceBetween('function syncRailActiveState()', '// history.pushState does not fire');
    assert.match(sync, /setStageLoading\(document\.getElementById\('suite-stage'\), false\)/,
        'syncRailActiveState must remove the scrim on every navigation');
});
