// The profile tier-limits tooltip renders server-provided values (from
// getUser/getMyFeatures) into innerHTML. A string such as
// `<img src=x onerror=...>` used to survive `value.toLocaleString()` (a no-op
// on strings) and become live markup. Values must be coerced to finite
// numbers and escaped before they reach the tooltip.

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
window.showToast = () => {};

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
            features: {
                tier: 'Evil',
                badges: [
                    {
                        name: 'evil_tier',
                        display_name: 'Evil',
                        color: '#ff0000',
                    },
                ],
                tier_limits: {
                    max_servers: PAYLOAD,
                    max_file_size_mb: PAYLOAD,
                    max_voice_minutes_per_day: -1,
                    max_pins_per_channel: 25,
                },
            },
        };
    },
    async getPresence() {
        return { status: 'online' };
    },
};

await import('../../src/js/members.js');

test('tier limit values render as inert text, numeric values still format', async () => {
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

    await window.showMemberProfile({ user_id: OTHER, id: OTHER });
    const badge = document.querySelector('.profile-badge');
    assert.ok(badge, 'badge rendered');

    badge.dispatchEvent(new window.Event('mouseenter'));
    const tooltip = document.getElementById('tier-limits-tooltip');
    assert.ok(tooltip, 'tooltip rendered');

    assert.equal(window.__pwned, undefined, 'no injected handler may run');
    const html = String(tooltip.innerHTML);
    assert.ok(!html.includes('<img'), 'payload must not become an element');
    assert.ok(html.includes('—'), 'non-numeric values fall back to a dash');
    assert.ok(html.includes('Unlimited'), '-1 still renders as Unlimited');
    assert.ok(html.includes('25'), 'legitimate numeric values still render');
});
