// Audit beyond the notifications bell: the user-tools menu trigger
// (#tools-btn) is the same disclosure shape -- a button whose announced
// state JS syncs (voice/controls.js paints aria-expanded true/false on
// every open/close of #user-tools-menu) -- but the SHIPPED markup in
// src/app.html carried aria-haspopup and aria-expanded="false" with no
// aria-controls, even though the menu it controls (#user-tools-menu,
// role="menu") sits right there in the page, hidden at rest. From first
// paint -- before wireVoiceControls() runs, on a cached page, or with JS
// slow to load -- assistive tech got an expanded state for a disclosure
// with no named target. Ship aria-controls="user-tools-menu" alongside
// the existing closed-at-rest paint so the shipped markup names the
// panel its aria-expanded describes.
//
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
const controls = readFileSync(
    new URL('../../src/js/features/voice/controls.js', import.meta.url), 'utf8');

function buttonTag() {
    const m = html.match(/<button\b[^>]*\bid="tools-btn"[^>]*>/i);
    return m ? m[0] : '';
}

function menuTag() {
    const m = html.match(/<div\b[^>]*\bid="user-tools-menu"[^>]*>/i);
    return m ? m[0] : '';
}

test('shipped tools button names the menu it controls', () => {
    const tag = buttonTag();
    assert.ok(tag, 'tools-btn button exists in shipped app.html');
    assert.match(tag, /aria-expanded="false"/, 'closed menu ships its collapsed state');
    assert.match(tag, /aria-controls="user-tools-menu"/,
        'disclosure names the menu it controls');
    assert.match(tag, /aria-haspopup="true"/, 'existing popup affordance is preserved');
    assert.match(tag, /aria-label="Tools"/, 'existing accessible name is preserved');
});

test('the controlled user-tools menu exists and is hidden at rest', () => {
    const tag = menuTag();
    assert.ok(tag, 'user-tools-menu exists in shipped app.html');
    assert.match(tag, /class="[^"]*\bhidden\b/,
        'menu ships hidden, so aria-expanded=false is truthful');
    assert.match(tag, /role="menu"/, 'controlled panel is the menu role');
});

test('JS sync path still owns aria-expanded on open and close', () => {
    assert.match(controls,
        /toolsBtn\.setAttribute\('aria-expanded', 'true'\)/,
        'openMenu paints the expanded state');
    assert.match(controls,
        /toolsBtn\.setAttribute\('aria-expanded', 'false'\)/,
        'closeMenu paints the same closed state the markup ships');
    assert.match(controls,
        /document\.getElementById\('user-tools-menu'\)/,
        'sync path resolves the same menu id the markup now names');
});
