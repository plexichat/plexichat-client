/**
 * The PlexiSum sheet-actions "..." trigger is a role=button / tabindex=0 span
 * (workspace/grid.js) whose committed :focus-visible rule drew a 1px outline,
 * while the sibling sheet controls use the token-backed 2px focus ring. Verify
 * the keyboard indicator now uses the shared --focus-ring token without
 * changing geometry or defeating the forced-colors system-colour outline.
 *
 * Reads stylesheets as text only - scalar/string assertions, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const univer = readFileSync(new URL('../../src/css/suite/plexisum-univer.css', import.meta.url), 'utf8');
const variables = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const reset = readFileSync(new URL('../../src/css/base/reset.css', import.meta.url), 'utf8');
const gridJs = readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/grid.js', import.meta.url), 'utf8');

/** Declaration block of a standalone rule (skips a comma-selector predecessor). */
function standaloneBlock(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<!,\\n)${escaped}\\s*\\{`, 'g');
    const m = re.exec(source);
    assert.ok(m, `${selector} standalone rule not found`);
    const open = source.indexOf('{', m.index);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('sheet-actions trigger is a real keyboard control', () => {
    assert.match(gridJs, /actions\.className = 'plexisum-sheet-actions'/);
    assert.match(gridJs, /actions\.setAttribute\('role', 'button'\)/);
    assert.match(gridJs, /actions\.setAttribute\('tabindex', '0'\)/);
});

test('sheet-actions focus uses the shared 2px --focus-ring token', () => {
    const focus = standaloneBlock(univer, '.plexisum-sheet-actions:focus-visible');
    assert.match(focus, /box-shadow:\s*var\(--focus-ring\)\s*;/, 'token-backed ring');
    assert.match(focus, /outline:\s*none\s*;/, 'clear the author outline');
    assert.doesNotMatch(focus, /outline:\s*1px/, 'no thin 1px outline');
    assert.doesNotMatch(focus, /box-shadow:\s*0 0 0 1px/, 'no thin literal ring');
});

test('hover colour cue and control geometry are unchanged', () => {
    const shared = standaloneBlock(univer, '.plexisum-sheet-actions:hover,\n.plexisum-sheet-actions:focus-visible');
    assert.match(shared, /color:\s*var\(--text-primary\)\s*;/);
    assert.doesNotMatch(shared, /outline|box-shadow/, 'ring belongs in the dedicated focus rule');
    const focus = standaloneBlock(univer, '.plexisum-sheet-actions:focus-visible');
    assert.doesNotMatch(
        focus,
        /\b(?:width|height|padding|margin|transform|position|top|left|border|outline-offset)\s*:/,
        'focus ring must be layout-neutral',
    );
});

test('--focus-ring is the shared >=2px double ring', () => {
    assert.match(
        variables,
        /--focus-ring:\s*0 0 0 2px var\(--bg-primary\),\s*0 0 0 4px var\(--ring\)\s*;/,
    );
});

test('forced-colors CanvasText outline still applies', () => {
    const fc = reset.slice(reset.indexOf('@media (forced-colors: active)'));
    assert.match(fc, /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important/);
    const focus = standaloneBlock(univer, '.plexisum-sheet-actions:focus-visible');
    assert.doesNotMatch(focus, /outline:\s*none\s*!important/, 'must not defeat the system-colour outline');
});
