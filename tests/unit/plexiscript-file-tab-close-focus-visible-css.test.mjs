/**
 * Hover-only affordance regression for the PlexiScript file-tab close
 * button (`.plexiscript-file-tab-close`).
 *
 * The control is a native <button type="button"> (project-files.js) that
 * rests dimmed: the base rule sets opacity 0.6, and only the :hover rule
 * lifted it to opacity 1 in the error ink. Keyboard focus therefore never
 * showed the emphasised affordance a mouse user gets on hover. The
 * :focus-visible rule must mirror the hover treatment without removing
 * the global focus ring from base/reset.css and without changing the
 * resting or hover presentation.
 *
 * Tests inspect sources as text only (scalar/boolean, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/plexiscript/project-files.js', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} not found`);
    const open = match.index + match[0].length - 1;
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

const base = ruleFor(css, '.plexiscript-file-tab-close');
const hover = ruleFor(css, '.plexiscript-file-tab-close:hover');
const focusVisible = ruleFor(css, '.plexiscript-file-tab-close:focus-visible');

test('the close control is a native focusable button', () => {
    assert.match(js, /document\.createElement\("button"\)/,
        'close control must be created as a <button>');
    assert.match(js, /close\.type = "button";/,
        'close control must be type=button');
    assert.match(js, /close\.className = "plexiscript-file-tab-close";/,
        'close control must carry the styled class');
});

test('resting and hover presentation are unchanged (the defect premise)', () => {
    assert.match(base, /opacity:\s*0\.6\s*;/, 'base rests dimmed at 0.6');
    assert.match(base, /cursor:\s*pointer\s*;/, 'base remains a pointer control');
    assert.match(hover, /opacity:\s*1\s*;/, 'hover lifts to full opacity');
    assert.match(hover, /color:\s*var\(--error\)\s*;/, 'hover uses the error ink');
});

test('keyboard focus mirrors the hover emphasis', () => {
    assert.match(focusVisible, /opacity:\s*1\s*;/,
        ':focus-visible must lift the dimmed button to full opacity like :hover');
    assert.match(focusVisible, /color:\s*var\(--error\)\s*;/,
        ':focus-visible must use the same error ink as :hover');
});

test('the fix does not remove the global focus ring', () => {
    assert.equal(/outline\s*:\s*(none|0)\b/.test(focusVisible), false,
        ':focus-visible must not strip the outline ring from base/reset.css');
});
