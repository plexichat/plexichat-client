// Audit of remaining shipped header/nav toggles after the
// mobile-members button fix (55e2581f): #sidebar-toggle-btn is the same
// disclosure shape -- a button whose announced state JS syncs
// (theme.js syncSidebarToggleState paints aria-expanded from the
// channel sidebar's .compact class on restore/click/mobile/disabled
// paths) -- but the SHIPPED markup in src/app.html carried
// aria-expanded="true" with no aria-controls. Unlike the members
// sidebar, the controlled panel shipped with no id at all
// (<aside class="channel-sidebar">), so there was no stable target for
// the button to name. setupSidebarToggle resolves that one aside via
// querySelector('.channel-sidebar') and its click handler toggles
// .compact on that panel only, so give the aside the stable id
// "channel-sidebar" and ship aria-controls="channel-sidebar" on the
// button alongside the existing expanded paint.
// #mobile-menu-btn is a different shape: openChannelSidebar() in
// mobile.js adds .open to BOTH the server and channel sidebars, so
// naming only the channel sidebar would be incomplete -- it is left
// for a fix that names both panels. The other header buttons
// (#search-btn, #pinned-btn, #server-settings-btn,
// #channel-header-menu-btn) open modals/menus and never sync
// aria-expanded, so they are not disclosure toggles of this shape.
//
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
const theme = readFileSync(new URL('../../src/js/ui/theme.js', import.meta.url), 'utf8');

function buttonTag() {
    const m = html.match(/<button\b[^>]*\bid="sidebar-toggle-btn"[^>]*>/i);
    return m ? m[0] : '';
}

function panelTag() {
    const m = html.match(/<aside\b[^>]*\bid="channel-sidebar"[^>]*>/i);
    return m ? m[0] : '';
}

test('shipped sidebar toggle names the panel it controls', () => {
    const tag = buttonTag();
    assert.ok(tag, 'sidebar-toggle-btn button exists in shipped app.html');
    assert.match(tag, /aria-expanded="true"/, 'expanded sidebar ships its expanded state');
    assert.match(tag, /aria-controls="channel-sidebar"/,
        'disclosure names the channel sidebar it controls');
    assert.match(tag, /aria-label="Collapse sidebar"/, 'existing accessible name is preserved');
});

test('the controlled channel sidebar exists with the named stable id', () => {
    const tag = panelTag();
    assert.ok(tag, 'channel-sidebar aside exists in shipped app.html');
    assert.match(tag, /id="channel-sidebar"/, 'controlled panel has the stable id the button names');
    assert.match(tag, /class="[^"]*\bchannel-sidebar\b/, 'controlled panel is the channel sidebar');
    assert.match(tag, /aria-label="Channels"/, 'controlled panel keeps its accessible name');
});

test('JS sync path still owns aria-expanded from the compact class', () => {
    assert.match(theme,
        /syncSidebarToggleState\(toggleBtn,\s*channelSidebar\)\s*\{[\s\S]*?toggleBtn\.setAttribute\(\s*['"]aria-expanded['"]/,
        'syncSidebarToggleState paints the expanded state from the compact flag');
    assert.match(theme,
        /querySelector\(\s*['"]\.channel-sidebar['"]\s*\)/,
        'setup resolves the same channel sidebar the markup now names');
    assert.match(theme,
        /toggleBtn\.onclick[\s\S]*?channelSidebar\.classList\.toggle\(\s*['"]compact['"]\s*\)/,
        'click handler compacts that one sidebar and nothing else');
});
