/**
 * PlexiSum grid context-menu stacking.
 *
 * openContextMenu() (src/js/suite/apps/plexisum/workspace/editing.js) appends
 * `.plexisum-context-menu` to <body>, so the fixed menu competes in the root
 * stacking context with the surfaces it can be opened over: `.plexisum-panel`
 * (share / range / versions side panel) sits at --z-modal (1000) and
 * `.plexisum-dialog-backdrop` one step above it at calc(--z-modal + 10). The
 * menu shipped at --z-overlay (500), i.e. under both: an open side panel
 * painted over the menu wherever they overlap and swallowed its rows.
 *
 * Every other body-appended menu in the client (components/context-menu.css,
 * emoji-picker, artifacts create menu, suite settings menu, voice context
 * menu) uses --z-context-menu (1100). Put this one on the same tier: above app
 * and dialog surfaces, below tooltips (1200) and toasts (1300).
 *
 * Scalar CSS-text assertions only - no DOM construction, no layout engine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => fs.readFileSync(
    fileURLToPath(new URL(`../../${rel}`, import.meta.url)), 'utf8',
);
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');

const css = stripComments(read('src/css/suite/plexisum.css'));
const variables = stripComments(read('src/css/base/variables.css'));
const editingJs = read('src/js/suite/apps/plexisum/workspace/editing.js');

/** Declaration body of the first exact `selector { ... }` rule. */
function blockFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', match.index);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unterminated CSS block: ${selector}`);
}

function tokenNumber(name) {
    const match = variables.match(new RegExp(`${name.replace(/-/g, '\\-')}:\\s*([0-9.]+)`));
    assert.ok(match, `missing numeric token ${name}`);
    return Number(match[1]);
}

const menu = blockFor(css, '.plexisum-context-menu');
const panel = blockFor(css, '.plexisum-panel');
const dialogBackdrop = blockFor(css, '.plexisum-dialog-backdrop');

test('the menu is body-appended, so it competes at the root', () => {
    assert.match(menu, /position:\s*fixed\s*;/, 'menu is fixed-positioned chrome');
    assert.match(
        editingJs,
        /document\.body\.appendChild\(menu\)/,
        'openContextMenu() mounts the menu on <body>, outside the panel tree',
    );
});

test('the surfaces the menu can be opened over outrank the old tier', () => {
    assert.match(panel, /z-index:\s*var\(--z-modal\)\s*;/,
        'the share/range/versions side panel sits on the modal tier');
    assert.match(
        dialogBackdrop,
        /z-index:\s*calc\(var\(--z-modal\) \+ 10\)\s*;/,
        'the in-app dialog backdrop sits one step above the panel',
    );
    assert.ok(
        tokenNumber('--z-context-menu') > tokenNumber('--z-modal'),
        '--z-overlay cannot clear --z-modal; the menu tier must',
    );
    assert.ok(
        tokenNumber('--z-context-menu') > tokenNumber('--z-overlay'),
        'the menu tier also clears plain app overlays',
    );
});

test('the menu uses the shared context-menu tier, not the app overlay tier', () => {
    assert.match(menu, /z-index:\s*var\(--z-context-menu\)\s*;/,
        'a menu belongs on the menu popup tier');
    assert.doesNotMatch(menu, /z-index:\s*var\(--z-overlay/,
        'the app overlay tier is below the panel and dialog surfaces');
    assert.doesNotMatch(menu, /z-index:\s*\d+\s*;/, 'no magic-number stacking');
});

test('the menu stays below tooltips and toasts', () => {
    assert.ok(
        tokenNumber('--z-tooltip') > tokenNumber('--z-context-menu'),
        'tooltips launched from the menu still win over it',
    );
    assert.ok(
        tokenNumber('--z-toast') > tokenNumber('--z-tooltip'),
        'toasts remain the top transient layer',
    );
});
