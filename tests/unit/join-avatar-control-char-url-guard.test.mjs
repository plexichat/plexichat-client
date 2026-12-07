/**
 * Federated Join avatar URLs must not smuggle an off-site authority past
 * `joinSafeMediaUrl` with control characters.
 *
 * The URL parser silently strips ASCII control characters (TAB, LF, CR, NUL,
 * DEL, ...) before resolving a URL. A value such as `/\t/evil.example/x.png`
 * therefore starts with a single "/" — so a scheme allow-list that only
 * checks the leading separator calls it a safe same-origin relative path —
 * yet the browser resolves it as the protocol-relative authority
 * `//evil.example/x.png` and loads the image from the remote host (leaking the
 * viewer's IP and enabling cross-instance tracking). Every other media URL
 * gate in the client (`sanitizeUrl`, `suite/shared/url-guard`,
 * `message-parser._isSafeUrl`) rejects raw control characters for exactly this
 * reason; the Join gate must do the same.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

globalThis.AppState = {
    currentUser: { id: '1000000000000000001', username: 'me' },
};
globalThis.PlexiAPI = { async request() { return {}; } };
globalThis.alert = () => {};
globalThis.confirm = () => true;
window.confirm = () => true;

await import('../../src/js/join.js');
const PlexiJoin = window.PlexiJoin;

const DEFAULT_AVATAR = '/static/img/default-avatar.png';

/** Payloads whose *raw* form looks like a relative path but whose parsed form
 *  is an off-site authority once the URL parser strips the control char. */
const CONTROL_CHAR_AUTHORITIES = [
    '/\t/evil.example/track.png',   // TAB
    '/\n/evil.example/track.png',   // LF
    '/\r/evil.example/track.png',   // CR
    '/\u0000/evil.example/track.png', // NUL
    '/\u007f/evil.example/track.png', // DEL
    '/\t\\evil.example/track.png',  // TAB + backslash authority
    '\\/\t/evil.example/track.png', // leading backslash pair + control char
];

function avatarFromMember(avatarUrl) {
    document.body.innerHTML = '';
    const el = PlexiJoin.createRemoteMemberElement({
        id: 'u1', username: 'remote', instance_id: 'inst',
        avatar_url: avatarUrl, presence: 'online',
    });
    return el.querySelector('img');
}

function avatarFromProfile(avatarUrl) {
    document.body.innerHTML = '';
    PlexiJoin.showRemoteUserProfile({
        id: 'u1', username: 'remote', instance_id: 'inst', avatar_url: avatarUrl,
    });
    return document.querySelector('.remote-user-profile .user-avatar-large img');
}

test('control-character authorities never reach a federated member avatar', () => {
    for (const payload of CONTROL_CHAR_AUTHORITIES) {
        const img = avatarFromMember(payload);
        assert.equal(
            img.getAttribute('src'),
            DEFAULT_AVATAR,
            `raw join avatar src must fall back to the default asset (got ${JSON.stringify(img.getAttribute('src'))})`,
        );
        assert.equal(
            img.src.includes('evil.example'),
            false,
            `parsed join avatar src must not resolve off-site (got ${img.src})`,
        );
    }
});

test('control-character authorities never reach the federated profile avatar', () => {
    for (const payload of CONTROL_CHAR_AUTHORITIES) {
        const img = avatarFromProfile(payload);
        assert.equal(
            img.getAttribute('src'),
            DEFAULT_AVATAR,
            `profile avatar raw src must fall back to the default asset (got ${JSON.stringify(img.getAttribute('src'))})`,
        );
        assert.equal(
            img.src.includes('evil.example'),
            false,
            `profile avatar must not resolve off-site (got ${img.src})`,
        );
    }
});

test('legitimate relative and absolute federated avatars are still rendered', () => {
    const relative = avatarFromMember('/api/v1/avatars/users/u1');
    assert.equal(relative.getAttribute('src'), '/api/v1/avatars/users/u1');

    const absolute = avatarFromMember('https://cdn.example/avatars/u1.png');
    assert.equal(absolute.getAttribute('src'), 'https://cdn.example/avatars/u1.png');
});
