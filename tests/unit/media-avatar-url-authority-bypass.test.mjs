// REGRESSION: control-character / backslash authorities in media + avatar sinks.
//
// The WHATWG URL parser removes ASCII TAB/CR/LF (and other C0 controls) from a
// URL *before* resolving it, and treats a backslash as a slash for http(s).
// A value such as "/\t/evil.example/x.png" therefore looks like a harmless
// root-relative path to a leading-separator check but resolves to the off-site
// authority "//evil.example/x.png".
//
// suite/apps/plexistash/media-url.js::safeMediaUrl (which feeds <img>/<video>/
// <audio>.src previews, download hrefs and the stash share avatars) and
// friends/lists/render-safety.js::safeAvatarUrl (which feeds a CSS url("...")
// background) used to hand that resolved off-site URL straight to the DOM.
// Every sibling gate — ui/sanitize.js::sanitizeUrl,
// suite/shared/url-guard.js::isSafeWebUrl, api/url-safety.js, join.js and
// modules/messages/* — refuses these shapes. These tests pin that parity and
// prove the bypass with happy-dom, not just by string inspection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const BASE = 'https://app.example/app.html';
const window = new Window({ url: BASE });
globalThis.window = window;
globalThis.document = window.document;

const { sanitizeUrl } = await import('../../src/js/ui/sanitize.js');
const { isSafeWebUrl } = await import('../../src/js/suite/shared/url-guard.js');
const { parseUrlUncached } = await import('../../src/js/api/url-safety.js');
const { safeMediaUrl, safeAvatarUrl: stashAvatarUrl } = await import(
    '../../src/js/suite/apps/plexistash/media-url.js'
);
const { safeAvatarUrl: friendAvatarUrl } = await import(
    '../../src/js/friends/lists/render-safety.js'
);
const { renderStashItemPreview } = await import(
    '../../src/js/suite/apps/plexistash/preview.js'
);

// Values whose control characters the parser deletes, turning a
// relative-looking value into an off-site authority.
const CONTROL_CHAR_BYPASS = [
    ['tab after slash', '/\t/evil.example/x.png'],
    ['LF after slash', '/\n/evil.example/x.png'],
    ['CR after slash', '/\r/evil.example/x.png'],
    ['tab before backslash authority', '/\t\\evil.example/x.png'],
    // Starts with a real scheme, but the embedded TAB is stripped, producing
    // "https://evil.example/x.png" from a value that spells "https:/".
    ['scheme with stripped tab', 'https:/\t/evil.example/x.png'],
];

// Leading separator pairs the parser reads as an authority, not a path.
const AUTHORITY_PREFIX_BYPASS = [
    ['protocol-relative', '//evil.example/x.png'],
    ['slash-backslash', '/\\evil.example/x.png'],
    ['backslash-slash', '\\/evil.example/x.png'],
    ['double backslash', '\\\\evil.example/x.png'],
];

const ALL_BYPASS = [
    ...CONTROL_CHAR_BYPASS.map(([name, value]) => [name, value, 'control']),
    ...AUTHORITY_PREFIX_BYPASS.map(([name, value]) => [name, value, 'authority']),
];

test('the payloads really resolve to an off-site authority without the fix', () => {
    for (const [name, payload] of ALL_BYPASS) {
        assert.equal(new URL(payload, BASE).hostname, 'evil.example', name);
    }
});

test('sibling URL guards reject the control-char payloads', () => {
    for (const [name, payload] of CONTROL_CHAR_BYPASS) {
        assert.equal(sanitizeUrl(payload), '', `${name}: sanitizeUrl`);
        assert.equal(isSafeWebUrl(payload), false, `${name}: isSafeWebUrl`);
    }
});

test('sibling URL guards reject the authority-prefix payloads', () => {
    for (const [name, payload] of AUTHORITY_PREFIX_BYPASS) {
        // api/url-safety.js is the single navigation/fetch gate and refuses a
        // leading "//", "/\", "\\" or "\/" as an authority before parsing.
        assert.equal(parseUrlUncached(payload, BASE), null, `${name}: url-safety parser`);
    }
});

test('stash media and avatar gates reject every obfuscated authority', () => {
    for (const [name, payload] of ALL_BYPASS) {
        assert.equal(Boolean(safeMediaUrl(payload)), false, `${name}: safeMediaUrl accepted it`);
        assert.equal(
            Boolean(stashAvatarUrl(payload)),
            false,
            `${name}: stash safeAvatarUrl accepted it`,
        );
    }
});

test('friend CSS avatar gate rejects every obfuscated authority', () => {
    for (const [name, payload] of ALL_BYPASS) {
        assert.equal(
            friendAvatarUrl(payload, window.location.origin),
            null,
            `${name}: friend safeAvatarUrl accepted it`,
        );
        assert.equal(friendAvatarUrl(payload, window.location.origin), null, 'cached rejection stays safe');
    }
});

function ticketDeps(mediaUrl) {
    return {
        createTicket: async () => ({ ticket: 't1' }),
        redeemTicket: async () => ({ media_url: mediaUrl }),
    };
}

test('no off-site URL reaches a real preview <img> sink', async () => {
    const item = { id: 7, item_type: 'file', title: 'x.png', metadata: { content_type: 'image/png' } };
    for (const [name, payload] of ALL_BYPASS) {
        const node = await renderStashItemPreview(item, ticketDeps(payload));
        assert.equal(node, null, `${name}: a preview node was built for the unsafe URL`);
    }
    // The legitimate path still renders with the expected local host.
    const good = await renderStashItemPreview(item, ticketDeps('/media/ok.png'));
    assert.equal(Boolean(good), true, 'legit relative media still renders');
    assert.equal(good.tagName, 'IMG');
    assert.equal(new URL(good.src).host, 'app.example');
});

test('no off-site URL reaches the friend avatar CSS background sink', () => {
    for (const [name, payload] of ALL_BYPASS) {
        const resolved = friendAvatarUrl(payload, window.location.origin);
        assert.equal(resolved, null, `${name}: guard returned a usable URL`);
        const el = document.createElement('div');
        if (resolved) el.style.backgroundImage = `url("${resolved}")`;
        assert.equal(el.style.backgroundImage, '', `${name}: off-site background was applied`);
    }
});

test('legitimate URLs are not weakened', () => {
    assert.equal(safeMediaUrl('https://cdn.example/a.png'), 'https://cdn.example/a.png');
    assert.equal(safeMediaUrl('/media/relative.png'), 'https://app.example/media/relative.png');
    assert.equal(stashAvatarUrl('https://cdn.example/a.png'), 'https://cdn.example/a.png');
    const raster = 'data:image/png;base64,AAAA';
    assert.equal(stashAvatarUrl(raster), raster);
    assert.equal(
        friendAvatarUrl('/avatar.png', 'https://app.example'),
        'https://app.example/avatar.png',
    );
    // Active schemes remain rejected on every gate.
    for (const bad of ['javascript:alert(1)', 'data:text/html,<svg onload=alert(1)>']) {
        assert.equal(Boolean(safeMediaUrl(bad)), false, bad);
        assert.equal(friendAvatarUrl(bad, window.location.origin), null, bad);
    }
});
