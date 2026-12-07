// Regression: PlexiScribe ribbon tabs are focusable custom controls
// (role="tab" + roving tabindex set in plexiscribe/toolbar/actions.js) with a
// `:hover` pointer cue but no component-level `:focus-visible` rule. Scalar
// CSS-contract check only: read stylesheets as text and assert declarations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_URL = new URL('../../src/css/features/plexiscribe.css', import.meta.url);
const css = readFileSync(CSS_URL, 'utf8');
const vars = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const reset = readFileSync(new URL('../../src/css/base/reset.css', import.meta.url), 'utf8');

/** Declaration body of an exact selector, comments stripped. */
function ruleBody(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp('(^|\\})' + '\\s*' + escaped + '\\s*\\{([\\s\\S]*?)\\}', 'm').exec(plain);
    assert.ok(match, "expected a " + selector + " { ... } rule in plexiscribe.css");
    return match[2];
}

test('ribbon tabs gain a token-backed, layout-neutral focus-visible ring', () => {
    const focus = ruleBody(css, '.plexiscribe-ribbon-tab:focus-visible');
    assert.match(focus, /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'keyboard focus uses the documented --focus-ring token');
    assert.match(focus, /outline:\s*none\s*;/,
        'component outline suppressed so only the layered token ring shows in normal themes');
    assert.equal(/(padding|margin|width|height|border|display|position|font-size)\s*:/.test(focus), false,
        'focus rule must not reflow the tab');
});

test('pointer cue and the shared ring token are intact', () => {
    assert.match(ruleBody(css, '.plexiscribe-ribbon-tab'), /cursor:\s*pointer\s*;/,
        'tab keeps its pointer affordance');
    assert.match(ruleBody(css, '.plexiscribe-ribbon-tab:hover'), /background:/,
        'hover cue is unchanged');
    assert.match(vars, /--focus-ring:\s*0 0 0 2px var\(--bg-primary\), 0 0 0 4px var\(--ring\)/,
        'the documented token is a layered, theme-aware ring');
});

test('focus rule preserves the forced-colors outline', () => {
    const focus = ruleBody(css, '.plexiscribe-ribbon-tab:focus-visible');
    assert.equal(/outline[^;]*!important/.test(focus), false,
        'component rule must not override forced-colors with !important');
    assert.match(reset, /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important/,
        'global forced-colors outline still wins');
});
