import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// channels.js is a global-script module: it reads AppState / PlexiAPI /
// ContextMenu as bare globals and publishes its entry points on `window`.
const window = new Window();
globalThis.window = window;

await import('../../src/js/channels.js');

const CHANNEL = { id: '9001', name: 'general', channel_type: 'text' };

function harness({ unreadCounts = {}, markUnread, acknowledge } = {}) {
    const items = [];
    globalThis.AppState = { unreadCounts };
    globalThis.ContextMenu = { show: (_x, _y, captured) => items.push(...captured) };
    globalThis.PlexiAPI = {
        markUnread: markUnread || (async () => ({ success: true, unread_count: 1 })),
        acknowledgeMessages: acknowledge || (async () => ({ success: true })),
        updateChannel: async () => ({ success: true }),
        createInvite: async () => ({ success: true }),
        deleteChannel: async () => ({ success: true }),
    };
    let uiUpdates = 0;
    globalThis.updateUnreadUI = () => { uiUpdates += 1; };
    return { items, uiUpdates: () => uiUpdates };
}

function openMenu() {
    window.showChannelContextMenu({ preventDefault() {} }, CHANNEL);
}

function itemByLabel(items, label) {
    const item = items.find((entry) => entry.label === label);
    assert.ok(item, `context menu is missing "${label}" (got: ${items.map((i) => i.label)})`);
    return item;
}

test('Mark as Unread stores the numeric count the API returns', async () => {
    // The API answers { success, unread_count }. Storing the whole response
    // made the count an object: never > 0, so no badge appeared, and it summed
    // as zero in the tab total -- the action looked like a no-op.
    const state = harness({
        markUnread: async () => ({ success: true, unread_count: 4 }),
    });
    openMenu();
    await itemByLabel(state.items, 'Mark as Unread').handler();

    assert.equal(globalThis.AppState.unreadCounts[CHANNEL.id], 4);
    assert.equal(typeof globalThis.AppState.unreadCounts[CHANNEL.id], 'number');
    assert.equal(state.uiUpdates(), 1, 'the sidebar must be repainted');
});

test('Mark as Unread tolerates a legacy bare-number response', async () => {
    const state = harness({ markUnread: async () => 7 });
    openMenu();
    await itemByLabel(state.items, 'Mark as Unread').handler();

    assert.equal(globalThis.AppState.unreadCounts[CHANNEL.id], 7);
});

test('a failed Mark as Unread leaves the stored count alone', async () => {
    const state = harness({
        markUnread: async () => ({ error: { code: 403, message: 'Access denied' } }),
    });
    openMenu();
    await itemByLabel(state.items, 'Mark as Unread').handler();

    assert.equal(globalThis.AppState.unreadCounts[CHANNEL.id], undefined);
    assert.equal(state.uiUpdates(), 0, 'nothing changed, so nothing to repaint');
});

test('a failed Mark as Read keeps the unread badge', async () => {
    const state = harness({
        unreadCounts: { [CHANNEL.id]: 3 },
        acknowledge: async () => ({ error: { code: 500, message: 'Internal server error' } }),
    });
    openMenu();
    await itemByLabel(state.items, 'Mark as Read').handler();

    assert.equal(
        globalThis.AppState.unreadCounts[CHANNEL.id],
        3,
        'an acknowledgement the server rejected must not clear the badge'
    );
});

test('Mark as Read clears the badge once the server acknowledges', async () => {
    const state = harness({ unreadCounts: { [CHANNEL.id]: 3 } });
    openMenu();
    await itemByLabel(state.items, 'Mark as Read').handler();

    assert.equal(globalThis.AppState.unreadCounts[CHANNEL.id], undefined);
    assert.equal(state.uiUpdates(), 1);
});
