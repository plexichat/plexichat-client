// A server-provided badge `icon` is untrusted text (emoji or URL), not
// markup: members.js must escape it so a hostile value renders inert instead
// of becoming live HTML (stored XSS via getUser/getMyFeatures). Only the
// hardcoded BADGE_MAP entries keep their icon markup.
//
// NOTE: assert on HTML strings here, never on live DOM nodes. A failed
// assertion that inspects a live happy-dom node can stall the node --test
// worker ("Promise resolution is still pending") instead of reporting.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;
globalThis.sanitizeCssColor = sanitize.sanitizeCssColor;

window.renderAvatar = () => {};

const ME = '1000000000000000001';
const OTHER = '1000000000000000002';

const PAYLOAD = '<img src=x onerror="window.__pwned=1">';

globalThis.AppState = {
    currentUser: { id: ME, username: 'me' },
    relationships: [],
};

globalThis.PlexiAPI = {
    async getUser() {
        return {
            badges: [
                { name: 'evil_custom', display_name: 'Evil', icon: PAYLOAD, color: '#ff0000' },
                { name: 'future_badge', display_name: 'Future', icon: '🧪', color: '#9333ea' },
                { name: 'no_icon_badge', display_name: 'Plain' },
                'staff',
                'mystery_string_badge',
            ],
        };
    },
    async getPresence() {
        return { status: 'online' };
    },
};

await import('../../src/js/members.js');

test('server badge icons render as inert text while known badges keep markup', async () => {
    document.body.innerHTML = `
        <div id="user-profile-modal">
            <div id="profile-avatar"></div>
            <div id="profile-presence-dot"></div>
            <div id="profile-username"></div>
            <div id="profile-user-id"></div>
            <div id="profile-status"></div>
            <div id="profile-created-at"></div>
            <div id="profile-badges"></div>
            <div id="profile-actions"></div>
        </div>
    `;
    const badgesEl = document.getElementById('profile-badges');

    await window.showMemberProfile({ user_id: OTHER, id: OTHER });

    assert.equal(window.__pwned, undefined, 'no injected handler may run');
    const html = String(badgesEl.innerHTML);
    assert.ok(!html.includes('<img'), 'payload must not become an element');
    assert.ok(html.includes('&lt;img'), 'payload markup must be escaped');
    assert.ok(html.includes('🧪'), 'emoji icons still render as text');
    assert.ok(html.includes('ph-lightning'), 'known staff badge keeps its icon markup');
    assert.ok(html.includes('ph-tag'), 'badges without a server icon keep the default glyph');
});
