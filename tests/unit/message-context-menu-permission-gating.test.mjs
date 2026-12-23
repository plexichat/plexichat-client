// Regression: the message actions menu decided what to show from authorship
// alone. It offered Add Reaction to a member without
// `messages.add_reactions` (the reaction route answers 403) and hid Delete
// from a server moderator who holds `messages.manage` (the delete route
// explicitly allows the author, a conversation OWNER/ADMIN, or a server
// moderator). Server permission bits only apply to server channels; in a DM,
// or before the permission map for the server has loaded, the menu must not
// lock the user out -- the server stays the final authority. Scalar label
// assertions only -- no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const AppState = {
    currentUser: { id: 'me' },
    currentServer: { id: 'srv1' },
    currentChannel: { id: 'ch1', channel_type: 'text' },
    messages: {},
    servers: [{ id: 'srv1', owner_id: 'owner' }],
    permissions: {},
};
globalThis.AppState = AppState;
window.AppState = AppState;

let shownItems = [];
window.ContextMenu = {
    show: (x, y, items) => { shownItems = items; },
    hide: () => {},
};

await import('../../src/js/modules/servers/permissions.js');
await import('../../src/js/modules/messages/message-actions.js');
const { MessageActions } = window;

const MESSAGE = {
    id: 'm1', channel_id: 'ch1', author_id: 'u-1',
    author_username: 'Ada', content: 'hello',
};

const OWN_MESSAGE = { ...MESSAGE, author_id: 'me' };

function labelsFor(message = MESSAGE, overrides = {}) {
    Object.assign(AppState, {
        currentServer: { id: 'srv1' },
        currentChannel: { id: 'ch1', channel_type: 'text' },
        permissions: {},
    }, overrides);
    shownItems = [];
    MessageActions.showMessageContextMenu({
        preventDefault() {},
        clientX: 24,
        clientY: 24,
        target: null,
        currentTarget: null,
    }, message);
    return shownItems.filter((item) => !item.separator).map((item) => item.label);
}

test('a member without messages.add_reactions is not offered Add Reaction', () => {
    const labels = labelsFor(MESSAGE, {
        permissions: { srv1: { 'messages.send': true, 'messages.add_reactions': false } },
    });
    assert.equal(labels.includes('Add Reaction'), false,
        'the reaction action would only 403 for this member');
});

test('Add Reaction stays when the grant is present or the map is not loaded', () => {
    const granted = labelsFor(MESSAGE, {
        permissions: { srv1: { 'messages.add_reactions': true } },
    });
    assert.equal(granted.includes('Add Reaction'), true, 'granted members keep the action');

    const unknown = labelsFor(MESSAGE, { permissions: {} });
    assert.equal(unknown.includes('Add Reaction'), true,
        'an unloaded permission map must fail open, not hide the action');
});

test('direct conversations ignore server permission bits', () => {
    const labels = labelsFor(MESSAGE, {
        currentServer: null,
        currentChannel: { id: 'dm1', channel_type: 'dm' },
        permissions: { srv1: { 'messages.add_reactions': false } },
    });
    assert.equal(labels.includes('Add Reaction'), true,
        'a DM has no server permission set to enforce');
});

test('Reply follows messages.send only when the permission set is known', () => {
    const denied = labelsFor(MESSAGE, {
        permissions: { srv1: { 'messages.send': false, 'messages.add_reactions': true } },
    });
    assert.equal(denied.includes('Reply'), false,
        'a member who cannot send has no use for Reply');

    const unknown = labelsFor(MESSAGE, { permissions: {} });
    assert.equal(unknown.includes('Reply'), true, 'unknown permissions fail open');
});

test('a messages.manage moderator can delete another member\'s message', () => {
    const moderator = labelsFor(MESSAGE, {
        permissions: { srv1: { 'messages.manage': true } },
    });
    assert.equal(moderator.includes('Delete'), true,
        'the backend allows server moderators to delete, so the menu must too');

    const plainMember = labelsFor(MESSAGE, {
        permissions: { srv1: { 'messages.manage': false } },
    });
    assert.equal(plainMember.includes('Delete'), false,
        'a plain member may not delete someone else\'s message');
});

test('authors keep Edit and Delete on their own messages', () => {
    const labels = labelsFor(OWN_MESSAGE, {
        permissions: { srv1: { 'messages.manage': false } },
    });
    assert.equal(labels.includes('Edit'), true);
    assert.equal(labels.includes('Delete'), true);
});
