// Audit beyond the user-tools menu button (#tools-btn): the mobile
// members trigger (#mobile-members-btn) is the same disclosure shape --
// a button whose announced state JS syncs (mobile.js paints
// aria-expanded via setMembersButtonState on every open/close of the
// members sidebar) -- but the SHIPPED markup in src/app.html carried
// aria-expanded="false" with no aria-controls, even though the single
// panel it controls (<aside id="members-sidebar">, class
// members-sidebar) sits right there in the page, hidden at rest.
// toggleMembersSidebar / openMembersSidebar in mobile.js add .open to
// that one sidebar and to nothing else, so ship
// aria-controls="members-sidebar" alongside the existing collapsed
// paint so the shipped markup names the panel its aria-expanded
// describes. The two other aria-expanded buttons still missing
// aria-controls are different shapes: #sidebar-toggle-btn controls the
// class-only compact state of the channel sidebar, and
// #mobile-menu-btn opens both the server and channel sidebars together
// -- neither names a single shipped panel with a stable id.
//
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
const mobile = readFileSync(new URL('../../src/js/mobile.js', import.meta.url), 'utf8');

function buttonTag() {
    const m = html.match(/<button\b[^>]*\bid="mobile-members-btn"[^>]*>/i);
    return m ? m[0] : '';
}

function panelTag() {
    const m = html.match(/<aside\b[^>]*\bid="members-sidebar"[^>]*>/i);
    return m ? m[0] : '';
}

test('shipped mobile members button names the panel it controls', () => {
    const tag = buttonTag();
    assert.ok(tag, 'mobile-members-btn button exists in shipped app.html');
    assert.match(tag, /aria-expanded="false"/, 'closed members list ships its collapsed state');
    assert.match(tag, /aria-controls="members-sidebar"/,
        'disclosure names the members sidebar it controls');
    assert.match(tag, /aria-label="Show members list"/, 'existing accessible name is preserved');
});

test('the controlled members sidebar exists and is hidden at rest', () => {
    const tag = panelTag();
    assert.ok(tag, 'members-sidebar aside exists in shipped app.html');
    assert.match(tag, /id="members-sidebar"/, 'controlled panel has the stable id the button names');
    assert.match(tag, /class="[^"]*\bmembers-sidebar\b/, 'controlled panel is the members sidebar');
    assert.match(tag, /class="[^"]*\bhidden\b/,
        'panel ships hidden, so aria-expanded=false is truthful');
});

test('JS sync path still owns aria-expanded on open and close', () => {
    assert.match(mobile,
        /setMembersButtonState\(isOpen\)\s*\{[\s\S]*?btn\.setAttribute\(\s*['"]aria-expanded['"]/,
        'setMembersButtonState paints the expanded state from the open flag');
    assert.match(mobile,
        /querySelector\(\s*['"]\.members-sidebar['"]\s*\)/,
        'toggle/open paths resolve the same members sidebar the markup now names');
});
