// Regression: loadFriendsForInvite interpolated getAvatarColor() straight into
// a `style="background: ..."` attribute and fed the server-controlled
// `avatar_url` into a CSS background unvalidated. The avatar palette is
// server-supplied capabilities data, so a value containing `"`/`;`/`}` can
// break out of the attribute (CSS injection / stored XSS), and a `javascript:`
// avatar URL is an unsafe media source. Both must pass the shared allowlists.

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
window.sanitizeUrl = sanitize.sanitizeUrl;
window.sanitizeCssColor = sanitize.sanitizeCssColor;
window.showElementLoading = () => {};
globalThis.showElementLoading = () => {};

// Simulate a hostile palette entry reaching the colour helper.
globalThis.getAvatarColor = () => 'red;background-image:url(https://evil.example/track)';

globalThis.AppState = {
    servers: [],
    channels: {},
    currentServer: { id: 's1' },
    currentUser: { id: 'me' },
    members: {},
    roles: {},
    relationships: [
        {
            user_id: 'u1',
            status: 'friend',
            username: '<img src=x onerror="window.__pwned=1">',
            avatar_url: 'javascript:window.__pwned=1',
        },
    ],
};

const { loadFriendsForInvite } = await import(
    '../../src/js/modules/servers/parts/server-membership.js'
);

test('friend invite rows escape names and sanitize colour/URL sinks', async () => {
    document.body.innerHTML = '<div id="friends-invite-list"></div>';

    await loadFriendsForInvite('s1');

    const list = document.getElementById('friends-invite-list');
    const avatar = list.querySelector('.friend-invite-avatar');
    assert.ok(avatar, 'avatar row rendered');

    const style = avatar.getAttribute('style') || '';
    assert.ok(!style.includes('background-image'), `no injected CSS declaration: ${style}`);
    assert.ok(!style.includes('evil.example'), `no injected URL: ${style}`);
    assert.ok(!style.includes('url('), `no CSS url(): ${style}`);

    const name = list.querySelector('.friend-invite-name');
    assert.equal(name.querySelector('img'), null, 'username cannot inject markup');
    assert.equal(window.__pwned, undefined, 'no script executed');

    const bg = avatar.style.backgroundImage || '';
    assert.ok(!bg.includes('javascript:'), `unsafe avatar URL rejected: ${bg}`);
    assert.ok(bg === '' || bg === 'initial', 'javascript: avatar URL produces no background image');
});
