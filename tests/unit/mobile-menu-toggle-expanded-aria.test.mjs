// Regression: the mobile hamburger toggled the channel sidebar open/closed but
// never declared or updated aria-expanded, so screen-reader users could not
// tell whether the navigation disclosure was expanded. Scalar/attribute source
// assertions only -- no DOM instantiation or deep-diffing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
const mobile = readFileSync(new URL('../../src/js/mobile.js', import.meta.url), 'utf8');

function menuButton(src) {
    const m = src.match(/<button\b[^>]*\bid="mobile-menu-btn"[^>]*>/i);
    return m ? m[0] : '';
}

function methodBody(src, name) {
    const m = src.match(new RegExp(`${name}\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n    \\},`));
    return m ? m[0] : '';
}

test('mobile menu button ships an initial aria-expanded state', () => {
    const btn = menuButton(html);
    assert.ok(btn, 'expected #mobile-menu-btn in app.html');
    assert.match(btn, /\baria-expanded="false"/,
        'the channel sidebar starts hidden, so the disclosure starts collapsed');
    assert.match(btn, /\baria-label="Open navigation"/,
        'the existing accessible name must be preserved');
});

test('setMenuButtonState mirrors the disclosure state onto aria-expanded', () => {
    assert.match(mobile,
        /setMenuButtonState\(isOpen\)\s*\{[\s\S]*?btn\.setAttribute\(\s*['"]aria-expanded['"]\s*,\s*String\(Boolean\(isOpen\)\)\s*\)/,
        'aria-expanded must be derived from the open state on every change');
});

test('open and close paths both refresh the menu button aria-expanded', () => {
    const open = methodBody(mobile, 'openChannelSidebar');
    assert.ok(open, 'expected openChannelSidebar in mobile.js');
    assert.match(open, /this\.setMenuButtonState\(true\)/,
        'opening the channel sidebar must announce aria-expanded=true');

    const close = methodBody(mobile, 'closeAllSidebars');
    assert.ok(close, 'expected closeAllSidebars in mobile.js');
    assert.match(close, /this\.setMenuButtonState\(false\)/,
        'every close path must announce aria-expanded=false');
});
