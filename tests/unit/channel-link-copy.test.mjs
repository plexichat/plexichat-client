// Channel permalinks: the channel context menu copies the channel route, and
// the builder keeps ids as strings and percent-encodes every part.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { buildChannelLink } = await import('../../src/js/modules/messages/message-link.js');

test('a server channel link uses the server and channel route', () => {
    const url = buildChannelLink(
        { id: '9007199254740993', server_id: 's1' },
        { origin: 'https://plexichat.example/' },
    );
    assert.equal(url, 'https://plexichat.example/app/servers/s1/channels/9007199254740993');
});

test('a direct message channel link uses the dm route', () => {
    const dm = buildChannelLink({ id: 'd1' }, { origin: 'https://plexichat.example' });
    assert.equal(dm, 'https://plexichat.example/app/dms/d1');
    const home = buildChannelLink(
        { id: 'd2' },
        { serverId: 'home', origin: 'https://plexichat.example' },
    );
    assert.equal(home, 'https://plexichat.example/app/dms/d2');
});

test('channel ids are percent-encoded and missing ids return an empty string', () => {
    const url = buildChannelLink(
        { id: 'c/1' },
        { serverId: 's?1', origin: 'https://plexichat.example' },
    );
    assert.equal(url, 'https://plexichat.example/app/servers/s%3F1/channels/c%2F1');
    assert.equal(buildChannelLink({}), '');
});

await import('../../src/js/channels.js');

const CHANNEL = { id: 'c1', server_id: 's1', name: 'general', channel_type: 'text' };
let shownItems = [];
globalThis.ContextMenu = { show: (_x, _y, items) => { shownItems = items; } };
let lastToast = null;
window.showToast = (message, type) => { lastToast = `${type}:${message}`; };
const copied = [];
window.copyToClipboard = (text, successMessage) => {
    copied.push({ text, successMessage });
    return Promise.resolve(true);
};
globalThis.AppState = { unreadCounts: {}, currentServer: { id: 's1' } };

function openChannelMenu(channel) {
    shownItems = [];
    copied.length = 0;
    lastToast = null;
    window.showChannelContextMenu({ clientX: 1, clientY: 2, preventDefault() {} }, channel);
    return shownItems;
}

test('the channel context menu copies a shareable channel link', () => {
    const items = openChannelMenu(CHANNEL);
    const item = items.find((entry) => entry.action === 'copy-channel-link');
    assert.ok(item, 'Copy Channel Link item exists');
    assert.equal(item.label, 'Copy Channel Link');
    item.handler();
    assert.equal(copied.length, 1);
    assert.equal(copied[0].text, 'https://plexichat.example/app/servers/s1/channels/c1');
    assert.equal(copied[0].successMessage, 'Channel link copied');
});

test('the channel context menu reports an error when no link can be built', () => {
    const items = openChannelMenu({ name: 'missing id', channel_type: 'text' });
    const item = items.find((entry) => entry.action === 'copy-channel-link');
    assert.ok(item, 'Copy Channel Link item exists');
    item.handler();
    assert.equal(copied.length, 0);
    assert.equal(lastToast, 'error:Unable to create channel link');
});
