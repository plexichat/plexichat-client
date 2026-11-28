/**
 * UI-202: invisible tab stop in the keyboard-open mobile bottom nav.
 *
 * src/js/mobile.js `_applyKeyboardAdjustments` hides `.mobile-nav` by setting
 * inline `transform: translateY(100%)`, `opacity: 0` and `pointerEvents: none`
 * while the virtual keyboard is open. CSS keeps the bar `display: block` in
 * mobile layout and src/app.html renders five native `<button class="mobile-nav-item">`
 * children, so pointer-events suppression alone left those buttons in the tab
 * order: tabbing from the composer landed on invisible controls. The fix marks
 * the hidden container `inert` in the same branch and clears it in
 * `_resetKeyboardAdjustments`, matching the codebase convention for hidden
 * modal backdrops (`setAttribute('inert','')`).
 *
 * Committed JS/CSS/HTML blobs are read from HEAD via git cat-file as text only
 * - scalar/string assertions, no happy-dom and no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const GD = '/root/code-plexichat/plexichat-client/.git';
const WT = '/root/code-plexichat/plexichat-client';
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

function git(...args) {
    return execFileSync('git', ['--git-dir=' + GD, '--work-tree=' + WT, ...args], {
        env,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
    });
}

const HEAD = git('rev-parse', 'HEAD').trim();
const committed = (rel) => git('cat-file', 'blob', `${HEAD}:${rel}`);

const mobileJs = committed('src/js/mobile.js');
const responsiveCss = committed('src/css/utilities/responsive.css');
const appHtml = committed('src/app.html');

function between(src, startMarker, endMarker) {
    const a = src.indexOf(startMarker);
    assert.notEqual(a, -1, `missing start marker: ${startMarker}`);
    const b = src.indexOf(endMarker, a + startMarker.length);
    assert.notEqual(b, -1, `missing end marker: ${endMarker}`);
    return src.slice(a, b);
}

test('keyboard-open bottom nav is painted off-screen but kept laid out', () => {
    const hide = between(
        mobileJs,
        '_applyKeyboardAdjustments(keyboardHeight)',
        '// Ensure the input area',
    );
    assert.match(hide, /mobileNav\.style\.transform = 'translateY\(100%\)'/);
    assert.match(hide, /mobileNav\.style\.opacity = '0'/);
    assert.match(hide, /mobileNav\.style\.pointerEvents = 'none'/);
    assert.equal(/mobileNav\.style\.display\s*=/.test(hide), false, 'not hidden via display');
    const navRule = between(
        responsiveCss,
        'body.mobile-layout .mobile-nav {',
        'body.mobile-layout .mobile-nav-items',
    );
    assert.match(navRule, /display:\s*block\s*;/, 'CSS keeps the nav laid out in mobile layout');
});

test('the hidden nav contains native, keyboard-focusable buttons', () => {
    assert.match(appHtml, /class="mobile-nav-item/, 'app.html renders mobile-nav-item buttons');
});

test('the off-screen nav is made non-focusable while hidden and restored on reset', () => {
    const pointerNone = mobileJs.indexOf("mobileNav.style.pointerEvents = 'none';");
    assert.notEqual(pointerNone, -1, 'hide branch suppresses pointer input');
    const inertSet = mobileJs.indexOf("mobileNav.setAttribute('inert', '')");
    assert.notEqual(inertSet, -1, 'hide branch sets inert on the hidden container');
    assert.ok(inertSet > pointerNone, 'inert is set in the hide branch, not the reset branch');

    const opacityReset = mobileJs.indexOf("mobileNav.style.opacity = '';");
    assert.notEqual(opacityReset, -1, 'reset branch restores paint');
    const inertClear = mobileJs.indexOf("mobileNav.removeAttribute('inert')");
    assert.notEqual(inertClear, -1, 'reset branch clears inert');
    assert.ok(inertClear > opacityReset, 'inert is cleared together with the restored styles');
});
