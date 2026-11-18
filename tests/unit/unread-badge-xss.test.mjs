import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// AppState.unreadCounts is assigned directly from the server's unread_counts
// map. The channel renderers interpolate those values into an innerHTML badge,
// so a non-numeric response must not become live markup.

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;

globalThis.AppState = {
    unreadCounts: {},
    channels: {},
    currentServer: null,
    currentUser: null,
    servers: [],
};

const { normalizeUnreadCount } = await import('../../src/js/unread-badge.js');
const { createChannelItem: createShellChannelItem } =
    await import('../../src/js/modules/servers/channels.js');
const { createChannelItem: createRailChannelItem } =
    await import('../../src/js/modules/servers/parts/server-list.js');

const XSS_PAYLOAD = '<img src=x onerror="window.__pwned=1">';

test('normalizeUnreadCount coerces hostile API values to a non-negative integer', () => {
    assert.equal(normalizeUnreadCount(XSS_PAYLOAD), 0);
    assert.equal(normalizeUnreadCount(NaN), 0);
    assert.equal(normalizeUnreadCount(Infinity), 0);
    assert.equal(normalizeUnreadCount(-5), 0);
    assert.equal(normalizeUnreadCount({}), 0);
    assert.equal(normalizeUnreadCount(null), 0);
    assert.equal(normalizeUnreadCount('7'), 7);
    assert.equal(normalizeUnreadCount(150), 150);
});

for (const [name, create] of [
    ['shell channel list', createShellChannelItem],
    ['server rail channel list', createRailChannelItem],
]) {
    test(`${name}: a hostile unread count cannot inject markup`, () => {
        AppState.unreadCounts = { c1: XSS_PAYLOAD };
        const item = create({ id: 'c1', name: 'general', channel_type: 'text' });
        const html = item.innerHTML;
        assert.ok(!html.includes('onerror'), `markup leaked into ${name}`);
        assert.ok(!html.includes('<img'), `an img tag leaked into ${name}`);
        assert.equal(item.querySelector('.unread-count-badge'), null);
    });

    test(`${name}: numeric unread counts still render a badge`, () => {
        AppState.unreadCounts = { c2: '7', c3: 150 };
        const seven = create({ id: 'c2', name: 'seven', channel_type: 'text' });
        const many = create({ id: 'c3', name: 'many', channel_type: 'text' });
        assert.equal(seven.querySelector('.unread-count-badge')?.textContent, '7');
        assert.equal(many.querySelector('.unread-count-badge')?.textContent, '99+');
    });
}
