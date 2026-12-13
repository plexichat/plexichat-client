// Audit of remaining shipped header/nav toggles after the
// sidebar-toggle fix (0eb55a28): #mobile-menu-btn ships
// aria-expanded="false" with no aria-controls, while mobile.js syncs
// aria-expanded (setMenuButtonState) on every open/close path.
// openChannelSidebar() adds .open to BOTH the server sidebar and the
// channel sidebar, and closeAllSidebars() removes it from both, so
// naming only one panel would be incomplete (the reason the earlier
// audit left this button unchanged). The channel sidebar now ships
// id="channel-sidebar"; give the server sidebar the matching stable
// id "server-sidebar" and ship
// aria-controls="server-sidebar channel-sidebar" (a space-separated
// IDREF list) so the shipped markup names both panels its expanded
// state describes. Every other aria-expanded button in app.html,
// suite.html and settings.html already ships aria-controls.
//
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
const mobile = readFileSync(new URL('../../src/js/mobile.js', import.meta.url), 'utf8');

function buttonTag() {
    const m = html.match(/<button\b[^>]*\bid="mobile-menu-btn"[^>]*>/i);
    return m ? m[0] : '';
}

function panelTag(id) {
    const m = html.match(new RegExp(`<aside\\b[^>]*\\bid="${id}"[^>]*>`, 'i'));
    return m ? m[0] : '';
}

test('shipped mobile menu button names both panels it controls', () => {
    const tag = buttonTag();
    assert.ok(tag, 'mobile-menu-btn button exists in shipped app.html');
    assert.match(tag, /aria-expanded="false"/, 'closed navigation ships its collapsed state');
    assert.match(tag, /aria-controls="server-sidebar channel-sidebar"/,
        'disclosure names both sidebars it opens');
    assert.match(tag, /aria-label="Open navigation"/, 'existing accessible name is preserved');
});

test('both controlled sidebars exist with the named stable ids', () => {
    const server = panelTag('server-sidebar');
    assert.ok(server, 'server-sidebar aside exists in shipped app.html');
    assert.match(server, /id="server-sidebar"/, 'server panel has the stable id the button names');
    assert.match(server, /class="[^"]*\bserver-sidebar\b/, 'named panel is the server sidebar');
    assert.match(server, /aria-label="Servers"/, 'server panel keeps its accessible name');
    const channel = panelTag('channel-sidebar');
    assert.ok(channel, 'channel-sidebar aside exists in shipped app.html');
    assert.match(channel, /id="channel-sidebar"/, 'channel panel has the stable id the button names');
    assert.match(channel, /class="[^"]*\bchannel-sidebar\b/, 'named panel is the channel sidebar');
    assert.match(channel, /aria-label="Channels"/, 'channel panel keeps its accessible name');
});

test('JS open/close paths still toggle both panels and sync aria-expanded', () => {
    assert.match(mobile,
        /openChannelSidebar\(\)\s*\{[\s\S]*?serverSidebar\?\.classList\.add\(\s*['"]open['"]\s*\)[\s\S]*?channelSidebar\?\.classList\.add\(\s*['"]open['"]\s*\)[\s\S]*?setMenuButtonState\(true\)/,
        'open path opens both sidebars and paints expanded=true');
    assert.match(mobile,
        /closeAllSidebars\([^)]*\)\s*\{[\s\S]*?querySelector\(\s*['"]\.server-sidebar['"]\s*\)\?\.\s*classList\.remove\(\s*['"]open['"]\s*\)[\s\S]*?querySelector\(\s*['"]\.channel-sidebar['"]\s*\)\?\.\s*classList\.remove\(\s*['"]open['"]\s*\)[\s\S]*?setMenuButtonState\(false\)/,
        'close path closes both sidebars and paints expanded=false');
    assert.match(mobile,
        /setMenuButtonState\(isOpen\)\s*\{[\s\S]*?getElementById\(\s*['"]mobile-menu-btn['"]\s*\)[\s\S]*?setAttribute\(\s*['"]aria-expanded['"]/,
        'setMenuButtonState paints the expanded state for mobile-menu-btn');
});
