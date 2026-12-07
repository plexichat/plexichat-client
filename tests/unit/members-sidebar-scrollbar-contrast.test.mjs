/**
 * Members-list scrollbar visibility guard.
 *
 * `.members-sidebar` (src/app.html, id="members-sidebar") is the viewport for
 * the member list: `overflow-y: auto` in layout/sidebar.css. The app paints a
 * global 6px WebKit scrollbar whose thumb is only 14% white
 * (utilities/effects.css). Against the sidebar's `--bg-primary` surface in any
 * dark theme that resolves to roughly 1.5:1 — well under the 3:1 WCAG 2.2
 * SC 1.4.11 floor for a non-text UI component — so scrolling the member list
 * has no visible affordance.
 *
 * The fix is one scoped rule using an existing design token (`--text-muted`),
 * with an id selector so it outranks the global `body ::-webkit-scrollbar-thumb`
 * and `body.theme-next ::-webkit-scrollbar-thumb` overrides. This test reads
 * stylesheets as text and asserts strings only — no DOM, no happy-dom
 * deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const membersCss = readFileSync(
    new URL('../../src/css/features/members.css', import.meta.url),
    'utf8',
);
const sidebarCss = readFileSync(
    new URL('../../src/css/layout/sidebar.css', import.meta.url),
    'utf8',
);
const tokensCss = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);
const effectsCss = readFileSync(
    new URL('../../src/css/utilities/effects.css', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector prelude (brace-balanced). */
function ruleFor(css, selector) {
    const at = css.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found`);
    const open = at + selector.length + 1;
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('the member list is a vertical scroll viewport', () => {
    const block = ruleFor(sidebarCss, '.members-sidebar');
    assert.match(block, /overflow-y:\s*auto\s*;/);
});

test('the global thumb is the low-contrast source of the defect', () => {
    const block = ruleFor(effectsCss, 'body ::-webkit-scrollbar-thumb');
    assert.match(block, /color-mix\(\s*in srgb,\s*var\(--text-primary\)\s+14%/);
});

test('members sidebar paints its thumb with an existing design token', () => {
    const block = ruleFor(membersCss, '#members-sidebar::-webkit-scrollbar-thumb');
    assert.match(block, /background:\s*var\(--text-muted\)\s*;/);
    // No new literal colour values — the token must exist in the palette.
    assert.doesNotMatch(block, /#[0-9a-f]{3,8}\b|rgb\(|oklch\(/i);
    assert.match(tokensCss, /--text-muted:\s*oklch\(/);
});

test('the scoped rule outranks the global and theme scrollbar overrides', () => {
    // id (1,0,1) beats body.class ::-pseudo (0,1,2) and body ::-pseudo:hover (0,0,3).
    assert.match(membersCss, /^#members-sidebar::-webkit-scrollbar-thumb\s*\{/m);
    assert.doesNotMatch(membersCss, /!important/);
});
