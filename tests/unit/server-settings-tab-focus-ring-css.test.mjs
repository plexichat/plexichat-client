/**
 * UI-156: keyboard focus ring for the server-settings rail tabs.
 *
 * In modules/servers/parts/server-settings-tabs.js each `.settings-tab` is a
 * focusable custom control (role="tab", roving tabindex) whose pointer
 * affordance is `cursor: pointer` plus a `:hover` background/ink shift.
 * layout/sidebar.css had no component-level `:focus-visible` rule for these
 * tabs. The fix adds an inset `box-shadow` ring (layout neutral) plus
 * `outline: none` at component specificity, placed after `.active`; the
 * global forced-colors `:focus-visible` rule (!important, CanvasText) still
 * wins once box-shadows are stripped. The ring is inset rather than the
 * outward `--focus-ring` token (2px + 4px reach): `.server-settings-nav`
 * packs its tabs at a 2px gap with one always-`.active` opaque tab, so a
 * DOM-later active sibling begins inside the outward ring band and paints
 * over the focused tab's bottom arm (the PlexiStash view-item geometry).
 *
 * Stylesheets are read from the committed HEAD blobs via `git cat-file`; the
 * committed tree is authoritative. Scalar/string assertions only - no
 * happy-dom is built and no parsed objects are deep-diffed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const ENV = { ...process.env };
delete ENV.GIT_DIR;
delete ENV.GIT_WORK_TREE;
delete ENV.GIT_INDEX_FILE;

const committed = (path) =>
    execFileSync('git', ['-C', ROOT, 'cat-file', 'blob', `HEAD:${path}`], {
        encoding: 'utf8',
        env: ENV,
    });

const css = committed('src/css/layout/sidebar.css');
const tabsJs = committed('src/js/modules/servers/parts/server-settings-tabs.js');
const uiJs = committed('src/js/modules/servers/parts/server-settings-ui.js');
const reset = committed('src/css/base/reset.css');
const vars = committed('src/css/base/variables.css');
const entry = committed('src/css/entry-main.css');

function blockFor(src, selector) {
    const plain = src.replace(/\/\*[\s\S]*?\*\//g, '');
    const at = plain.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `missing rule: ${selector}`);
    const open = plain.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced rule: ${selector}`);
}

test('server-settings tabs are focusable role=tab controls with a roving tabindex', () => {
    assert.equal(tabsJs.includes("tab.setAttribute('role', 'tab');"), true,
        'server-settings tabs expose role=tab');
    assert.match(tabsJs, /setAttribute\('tabindex', index === 0 \? '0' : '-1'\)/,
        'only the active tab is a document Tab stop');
    assert.equal(uiJs.includes("tabs: [...modal.querySelectorAll('.settings-tab')],"), true,
        'the tab semantics are applied to the .settings-tab rail');
});

test('the tabs keep their pointer affordance (cursor + hover cue)', () => {
    assert.match(blockFor(css, '.server-settings-nav .settings-tab'), /cursor:\s*pointer\s*;/);
    const hover = blockFor(css, '.server-settings-nav .settings-tab:hover');
    assert.match(hover, /background\s*:/);
    assert.match(hover, /color\s*:/);
});

test('the tabs gain a token-backed, layout-neutral inset focus ring', () => {
    const focus = blockFor(css, '.server-settings-nav .settings-tab:focus-visible');
    assert.match(focus, /outline:\s*none\s*;/,
        'component overrides the normal-theme global outline at its specificity');
    assert.match(focus, /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'keyboard focus draws the 2px --ring marker inset, inside the tab');
    assert.equal(/outline(?!-offset)\s*:(?!\s*none)/.test(focus), false,
        'no new outline colour declaration in the focus rule');
    assert.equal(/\b(?:padding|margin|width|height|border|display|position|font-size|gap)\s*:/.test(focus), false,
        'focus rule changes no geometry - the ring is layout-neutral');
});

test('the inset ring avoids the 2px-packed active sibling painting over an outward ring', () => {
    const nav = blockFor(css, '.server-settings-nav');
    const gap = Number(nav.match(/gap:\s*([0-9.]+)px\s*;/)[1]);
    assert.equal(gap, 2, 'the rail packs its tabs 2px apart');
    assert.match(vars, /--focus-ring:\s*0 0 0 2px var\(--bg-primary\), 0 0 0 4px var\(--ring\)/,
        'the outward --focus-ring token reaches 4px out, past the 2px gap');
    assert.ok(gap < 4, 'a DOM-later active sibling begins inside the old ring band');
    const active = blockFor(css, '.server-settings-nav .settings-tab.active');
    assert.match(active, /background:\s*var\(--accent\)\s*;/,
        'the active tab carries the opaque accent fill');
    assert.equal(/box-shadow:\s*inset 0 0 0 2px/.test(active), false,
        'the resting active tab carries no focus ring to clobber');
    const activeFocus = blockFor(css, '.server-settings-nav .settings-tab.active:focus-visible');
    assert.match(activeFocus, /box-shadow:\s*inset 3px 0 0 currentcolor, inset 0 0 0 2px var\(--color-primary-contrast\)\s*;/,
        'the active tab keeps its inset left bar, listed first, under the on-accent ring');
});

test('the focus rule follows .active so the ring beats the active inset shadow', () => {
    assert.equal(
        css.indexOf('.server-settings-nav .settings-tab:focus-visible {') >
            css.indexOf('.server-settings-nav .settings-tab.active {'),
        true,
    );
});

test('the --focus-ring token is the documented double box-shadow ring', () => {
    assert.match(vars, /--focus-ring:\s*0 0 0 2px var\(--bg-primary\), 0 0 0 4px var\(--ring\)/);
});

test('forced-colors still supplies the CanvasText outline', () => {
    assert.match(reset, /@media \(forced-colors: active\)/);
    assert.match(reset, /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important/,
        'global forced-colors outline wins once author shadows are stripped');
});

test('sidebar.css loads after reset.css so the scoped rule can override', () => {
    assert.equal(entry.indexOf('./layout/sidebar.css') > entry.indexOf('./base/reset.css'), true);
});
