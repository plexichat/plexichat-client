/**
 * The federated "remote user profile" modal renders the user's avatar as a
 * bare <img> in a fixed-size circular frame. When the avatar URL is slow or
 * fails to load, the frame had no placeholder fill of its own and the image
 * had alt="", so the user saw a broken-image glyph floating in an empty box
 * with no label and no surface behind it.
 *
 * This is a scalar contract check: assert the rendered alt attribute is
 * non-empty and that the stylesheet gives the avatar frame a token-backed
 * placeholder background. No DOM deep-diffing, no live-node formatting.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;

globalThis.AppState = {
    currentUser: { id: '1000000000000000001', username: 'me' },
};
globalThis.PlexiAPI = { async request() { return {}; } };
globalThis.alert = () => {};
globalThis.confirm = () => true;
window.confirm = () => true;

await import('../../src/js/join.js');
const PlexiJoin = window.PlexiJoin;

const CSS = fs.readFileSync(
    path.join(fileURLToPath(new URL('../../src/css', import.meta.url)), 'join.css'),
    'utf8',
);

/** Declaration body of the `.remote-user-profile .user-avatar-large` rule. */
function avatarFrameRule(source) {
    const match = /\.remote-user-profile\s+\.user-avatar-large\s*\{([\s\S]*?)\}/.exec(source);
    assert.ok(match, 'expected a `.remote-user-profile .user-avatar-large` rule in join.css');
    return match[1];
}

test('remote profile avatar has a descriptive alt attribute', () => {
    document.body.innerHTML = '';
    PlexiJoin.showRemoteUserProfile({
        id: 'u1',
        username: 'federated-user',
        instance_id: 'remote.example',
        avatar_url: '/uploads/avatar.png',
    });

    const img = document.querySelector('.remote-user-profile .user-avatar-large img');
    assert.ok(img !== null, 'the avatar image is rendered');
    const alt = img.getAttribute('alt') || '';
    assert.equal(alt.trim().length > 0, true, 'a failed avatar must still expose alt text');
    assert.equal(/avatar|photo|profile/i.test(alt), true, 'alt should describe the avatar');
});

test('remote profile avatar frame has a token-backed placeholder background', () => {
    const rule = avatarFrameRule(CSS);
    assert.match(
        rule,
        /background:\s*var\(--bg-tertiary\)\s*;/,
        'the avatar frame needs a placeholder fill for slow/failed images',
    );
    assert.doesNotMatch(
        rule,
        /background[^;]*#(?:[0-9a-f]{3,8})\b|background[^;]*oklch\(|background[^;]*rgb\(/i,
        'the placeholder must use a design token, not a hard-coded colour',
    );
});
