import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// Federation input is remote-instance controlled: a hostile instance answers
// Join/list and emits Join_request websocket events, so every Join field
// rendered into the DOM must be treated as untrusted text. These tests pin
// that contract for the Join request notification, the Join panel, and the
// remote-presence selector.
//
// Assertion hygiene: hostile payloads become LIVE nodes pre-fix, and
// formatting a live happy-dom node into an assertion message stalls the
// worker instead of reporting (see member-badge-icon-xss, which asserts on
// strings for the same reason). Every assertion below therefore compares
// only strings, numbers, booleans, or null — never a live element.

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

// Install the real escapers behind the same bridges production uses.
const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;

globalThis.AppState = {
    currentUser: { id: '1000000000000000001', username: 'me' },
};

const requests = [];
globalThis.PlexiAPI = {
    async request(url, options) {
        requests.push({ url, options });
        return {};
    },
};
globalThis.alert = () => {};
globalThis.confirm = () => true;
window.confirm = () => true;

await import('../../src/js/join.js');
const PlexiJoin = window.PlexiJoin;

// data: URLs decode without touching the network, so a live-node payload
// can never stall the runner on a fetch (and happy-dom leaves inline
// handlers inert, so nothing executes either way).
const IMG_PAYLOAD = '<img src="data:,x" onerror="window.__pwned=1">';
const ATTR_BREAKOUT = `r1" onclick="window.__pwned=1" data-x="`;

function clearBody() {
    document.body.innerHTML = '';
    requests.length = 0;
    delete window.__pwned;
}

// The request notification arms a 30s auto-remove timer per render; run
// those renders on the mocked clock (the established t.mock.timers pattern)
// so the suite never waits out a real timer.
function withMockTimers(t) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.after(() => t.mock.timers.reset());
}

test('Join request notification renders the remote instance id as inert text', (t) => {
    withMockTimers(t);
    clearBody();

    PlexiJoin.showJoinRequestNotification({
        remote_instance_id: IMG_PAYLOAD,
        request_id: 'req-1',
    });

    const notification = document.querySelector('.Join-request-notification');
    assert.equal(notification !== null, true, 'notification is rendered');
    assert.equal(
        notification.querySelectorAll('img').length,
        0,
        'a hostile instance id must not become a live element',
    );
    assert.equal(
        notification.querySelector('.notification-text').textContent.includes(IMG_PAYLOAD),
        true,
        'the instance id is shown as literal text',
    );
});

test('Join request buttons carry no inline handlers and act on the raw id', async (t) => {
    withMockTimers(t);
    clearBody();

    PlexiJoin.showJoinRequestNotification({
        remote_instance_id: 'remote.example',
        request_id: ATTR_BREAKOUT,
    });

    const notification = document.querySelector('.Join-request-notification');
    assert.equal(notification !== null, true, 'notification is rendered');
    assert.equal(
        notification.querySelectorAll('[onclick]').length,
        0,
        'request ids must never pass through an HTML attribute',
    );

    assert.equal(notification.querySelector('.btn-success') !== null, true, 'approve button exists');
    notification.querySelector('.btn-success').click();
    await new Promise((resolve) => { setImmediate(resolve); });

    assert.equal(
        requests.some((r) => r.url === `/Join/${ATTR_BREAKOUT}/approve`),
        true,
        `approve fetches the raw id (got ${JSON.stringify(requests.map((r) => r.url))})`,
    );
});

test('Join request notification auto-removes without stranding timers', (t) => {
    withMockTimers(t);
    clearBody();

    PlexiJoin.showJoinRequestNotification({
        remote_instance_id: 'remote.example',
        request_id: 'req-1',
    });
    assert.equal(document.querySelectorAll('.Join-request-notification').length, 1);

    t.mock.timers.tick(30000);
    assert.equal(document.querySelectorAll('.Join-request-notification').length, 0);
});

test('Join panel renders federated fields as inert text without inline handlers', () => {
    clearBody();
    PlexiJoin.activeJoins.set('j1', {
        Join_id: `j1' onclick='window.__pwned=1`,
        remote_instance_id: IMG_PAYLOAD,
        remote_url: 'javascript:window.__pwned=1',
        status: 'active"><img src="data:,x" onerror="window.__pwned=1">',
    });

    PlexiJoin.showJoinPanel();

    const panel = document.querySelector('.Join-panel');
    assert.equal(panel !== null, true, 'panel is rendered');
    assert.equal(panel.querySelectorAll('img').length, 0, 'federated fields must not become live elements');
    assert.equal(panel.querySelectorAll('[onclick]').length, 0, 'Join ids must never pass through an HTML attribute');
    const info = panel.querySelector('.Join-info').textContent;
    assert.equal(info.includes(IMG_PAYLOAD), true, 'instance id is shown as literal text');
    assert.equal(info.includes('javascript:window.__pwned=1'), true, 'remote url is shown as literal text');
    assert.equal(window.__pwned, undefined, 'no payload executed while rendering');
});

test('Join panel break button acts on the raw id through a listener', async () => {
    clearBody();
    const hostileId = `j1'"><img src="data:,x" onerror="window.__pwned=1">`;
    PlexiJoin.activeJoins.set('j1', {
        Join_id: hostileId,
        remote_instance_id: 'remote.example',
        remote_url: 'https://remote.example',
        status: 'active',
    });

    PlexiJoin.showJoinPanel();

    const panel = document.querySelector('.Join-panel');
    assert.equal(panel !== null, true, 'panel is rendered');
    assert.equal(panel.querySelectorAll('[onclick]').length, 0);
    assert.equal(panel.querySelector('.Join-actions .btn-danger') !== null, true, 'break button exists');
    panel.querySelector('.Join-actions .btn-danger').click();
    await new Promise((resolve) => { setImmediate(resolve); });

    assert.equal(
        requests.some((r) => r.url === `/Join/${hostileId}/break`),
        true,
        `break fetches the raw id (got ${JSON.stringify(requests.map((r) => r.url))})`,
    );
    assert.equal(window.__pwned, undefined, 'no payload executed while acting');
});

test('remote presence updates tolerate hostile selector characters', () => {
    clearBody();
    document.body.innerHTML = '<div class="member-list"></div>';

    let threw = null;
    try {
        PlexiJoin.updateRemoteUserPresence('u1"][data-x="', 'i1"][data-y="', 'online"><img src="data:,x">');
        // An embedded double quote closes the attribute selector early,
        // which throws when interpolated raw.
        PlexiJoin.updateRemoteUserPresence('oddb"u1', 'inst"i1', 'online');
    } catch (err) {
        threw = String(err && err.message);
    }
    assert.equal(threw, null, `presence update must not throw (threw: ${threw})`);
    assert.equal(document.querySelectorAll('img').length, 0);
});

test('remote member avatars reject protocol-relative URLs', () => {
    clearBody();

    // A protocol-relative avatar ("//evil.example/x") starts with "/", so the
    // old allow list ("/" is a permitted prefix) let it through to <img src>
    // and the viewer's browser fetched it from the remote host with the page's
    // scheme. It must fall back to the bundled default instead.
    const hostile = PlexiJoin.createRemoteMemberElement({
        id: 'u1',
        username: 'remote',
        avatar_url: '//evil.example/track.png',
        instance_id: 'inst',
        presence: 'online',
    });
    const hostileSrc = hostile.querySelector('img').src;
    assert.equal(
        hostileSrc.includes('evil.example'),
        false,
        `a protocol-relative avatar must not reach src (got ${hostileSrc})`,
    );
    assert.equal(
        hostileSrc.endsWith('/static/img/default-avatar.png'),
        true,
        `unsafe avatar falls back to the default asset (got ${hostileSrc})`,
    );

    // A normal same-origin relative avatar is still accepted unchanged.
    const relative = PlexiJoin.createRemoteMemberElement({
        id: 'u2',
        username: 'remote',
        avatar_url: '/uploads/avatar.png',
        instance_id: 'inst',
        presence: 'online',
    });
    assert.equal(
        relative.querySelector('img').src.endsWith('/uploads/avatar.png'),
        true,
        'a relative avatar is preserved',
    );
});

test('remote member avatars reject backslash authority URLs', () => {
    clearBody();

    // A browser reads a leading backslash as a forward slash for http(s), so
    // "/\", "\/" and "\\" open the same off-site authority as "//". The old
    // guard only rejected the literal "//", letting a federated avatar fetch
    // from a remote host. Each spelling must fall back to the bundled default.
    for (const hostile of [
        '/\\evil.example/track.png',
        '\\/evil.example/track.png',
        '\\\\evil.example/track.png',
    ]) {
        const el = PlexiJoin.createRemoteMemberElement({
            id: 'u1',
            username: 'remote',
            avatar_url: hostile,
            instance_id: 'inst',
            presence: 'online',
        });
        const src = el.querySelector('img').src;
        assert.equal(
            src.includes('evil.example'),
            false,
            `a backslash authority avatar must not reach src (got ${src})`,
        );
        assert.equal(
            src.endsWith('/static/img/default-avatar.png'),
            true,
            `unsafe avatar falls back to the default asset (got ${src})`,
        );
    }
});

test('remote user profile keeps a hostile avatar out of the modal markup', () => {
    clearBody();

    // joinSafeMediaUrl only vouches for the scheme, so a federated avatar may
    // still carry quote characters. Interpolating it into the modal's
    // `src="..."` let it close the attribute and inject a live ``onerror``
    // handler (the attacker URL never loads, so the handler fires) — stored
    // XSS from a remote instance. The URL must be assigned through the DOM
    // property instead.
    PlexiJoin.showRemoteUserProfile({
        id: 'u1',
        username: 'remote',
        instance_id: 'inst',
        avatar_url: 'https://evil.example/x" onerror="window.__pwned=1',
    });

    const modal = document.querySelector('.remote-user-profile');
    assert.equal(modal !== null, true, 'profile modal is rendered');
    assert.equal(
        modal.querySelectorAll('[onerror]').length,
        0,
        'a federated avatar must not inject an event-handler attribute',
    );
    assert.equal(window.__pwned, undefined, 'no payload executed while rendering');

    const img = modal.querySelector('.user-avatar-large img');
    assert.equal(img !== null, true, 'the avatar image is rendered');
    assert.equal(
        img.hasAttribute('onerror'),
        false,
        'the avatar carries no onerror attribute',
    );

    // A normal relative avatar is still applied unchanged.
    clearBody();
    PlexiJoin.showRemoteUserProfile({
        id: 'u2',
        username: 'remote',
        instance_id: 'inst',
        avatar_url: '/uploads/avatar.png',
    });
    assert.equal(
        document.querySelector('.user-avatar-large img').src.endsWith('/uploads/avatar.png'),
        true,
        'a safe avatar is preserved',
    );
});
