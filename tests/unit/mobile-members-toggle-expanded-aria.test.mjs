// Regression: the mobile members disclosure button toggled the members
// sidebar open/closed (mirrored only by the `.active` class) but never
// declared or updated `aria-expanded`, so assistive tech could not tell
// whether the members list was shown and the state went stale on every
// close path (overlay click, swipe, channel switch, checkMobile).
// Scalar/attribute source assertions only -- no DOM instantiation/diffing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
const mobile = readFileSync(new URL('../../src/js/mobile.js', import.meta.url), 'utf8');

function membersButton(src) {
    const m = src.match(/<button\b[^>]*\bid="mobile-members-btn"[^>]*>/i);
    return m ? m[0] : '';
}

test('mobile members button ships an initial aria-expanded state', () => {
    const btn = membersButton(html);
    assert.ok(btn, 'expected #mobile-members-btn in app.html');
    assert.match(btn, /\baria-expanded="false"/,
        'the members sidebar starts hidden, so the disclosure starts collapsed');
    assert.match(btn, /\baria-label="Show members list"/,
        'the existing accessible name must be preserved');
});

test('setMembersButtonState mirrors the disclosure state onto aria-expanded', () => {
    assert.match(mobile,
        /setMembersButtonState\(isOpen\)\s*\{[\s\S]*?btn\.setAttribute\(\s*['"]aria-expanded['"]\s*,\s*String\(Boolean\(isOpen\)\)\s*\)/,
        'aria-expanded must be derived from the open state alongside the .active class');
});

test('every members-sidebar state-change path routes through setMembersButtonState', () => {
    const calls = mobile.match(/setMembersButtonState\((?:true|false)\)/g) || [];
    assert.ok(calls.length >= 4,
        `expected the state sync on all toggle/open/close paths, found ${calls.length}`);
});
