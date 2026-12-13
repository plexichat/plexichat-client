// Audit beyond the artifacts disclosure toggle: the settings-page mobile
// menu button (#settings-mobile-menu-btn) is the same shape -- a disclosure
// trigger whose state JS syncs (settings-page.js syncExpanded() paints
// aria-expanded from the sidebar's `open` class and is called at init with
// the comment "closed at rest") -- but the SHIPPED markup in
// src/settings.html carried no initial state paint at all: only
// aria-label="Open settings navigation", with no aria-expanded and no
// aria-controls, and the sidebar it controls had no id to reference. From
// first paint -- before DOMContentLoaded runs syncExpanded(), on a cached
// page, or with JS slow to load -- assistive tech got a generically named
// button with no expanded state for a disclosure whose target is right
// there in the page. Ship the closed-at-rest state syncExpanded() paints
// (expanded=false, controls=settings-sidebar) so the shipped markup and
// the sync path agree from the start.
//
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');
const settingsPage = readFileSync(new URL('../../src/js/settings-page.js', import.meta.url), 'utf8');

function buttonTag() {
    const m = html.match(/<button\b[^>]*\bid="settings-mobile-menu-btn"[^>]*>/i);
    return m ? m[0] : '';
}

function sidebarTag() {
    const tags = html.match(/<aside\b[^>]*>/gi) || [];
    const matches = tags.filter((tag) => /class=["'][^"']*\bsettings-sidebar\b/.test(tag));
    assert.equal(matches.length, 1, 'exactly one settings sidebar is present');
    return matches[0];
}

test('shipped settings mobile menu button carries the closed-at-rest paint', () => {
    const tag = buttonTag();
    assert.ok(tag, 'settings-mobile-menu-btn button exists in shipped settings.html');
    assert.match(tag, /aria-expanded="false"/, 'closed drawer ships its collapsed state');
    assert.match(tag, /aria-controls="settings-sidebar"/, 'disclosure names the sidebar it controls');
    assert.match(tag, /aria-label="Open settings navigation"/, 'existing accessible name is preserved');
    assert.match(tag, /type="button"/, 'trigger is a plain button, not a submit control');
});

test('the controlled settings sidebar exists, is closed at rest, and carries the referenced id', () => {
    const tag = sidebarTag();
    assert.match(tag, /id="settings-sidebar"/, 'aria-controls target id exists on the sidebar');
    assert.doesNotMatch(tag, /class="[^"]*\bopen\b/, 'sidebar ships without the open class, so aria-expanded=false is truthful');
});

test('JS sync path still owns aria-expanded on every open/close transition', () => {
    assert.match(settingsPage, /mobileMenuBtn\.setAttribute\("aria-expanded", isOpen \? "true" : "false"\)/,
        'syncExpanded derives the painted state from the sidebar open class');
    assert.match(settingsPage, /syncExpanded\(\); \/\/ closed at rest/,
        'init paints the same closed state the shipped markup now carries');
});
