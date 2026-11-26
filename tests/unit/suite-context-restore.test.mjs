import test from 'node:test';
import assert from 'node:assert/strict';

import {
    describeContext,
    formatContextRestore,
    hasRestoreContext,
} from '../../src/js/suite/shared/context-restore.js';

test('describeContext prefers names and formats channel/server pairs', () => {
    const route = { serverId: '42', channelId: '99' };
    assert.equal(describeContext(route, { channelName: 'general', serverName: 'Acme' }), '#general on Acme');
    assert.equal(describeContext(route, { channelName: '#general', serverName: 'Acme' }), '#general on Acme');
    assert.equal(describeContext(route), '#99 on 42');
});

test('describeContext handles conversation and partial contexts', () => {
    assert.equal(describeContext({ conversationId: '7' }, { conversationName: 'Sam' }), '#Sam');
    assert.equal(describeContext({ serverId: '42' }), 'Server 42');
    assert.equal(describeContext({ appId: 'plexisum' }), '');
    assert.equal(describeContext(null), '');
});

test('formatContextRestore explains what will be restored', () => {
    assert.equal(
        formatContextRestore({ serverId: '42', channelId: '99' }, { channelName: 'general', serverName: 'Acme' }),
        'Chat context will be restored to #general on Acme',
    );
    assert.equal(formatContextRestore({ appId: 'plexisum' }), 'Your last chat will be restored');
});

test('hasRestoreContext only accepts explicit server/channel data', () => {
    assert.equal(hasRestoreContext({ serverId: '42' }), true);
    assert.equal(hasRestoreContext({ channelId: '99' }), true);
    assert.equal(hasRestoreContext({ conversationId: '7' }), true);
    assert.equal(hasRestoreContext({ appId: 'plexisum' }), false);
    assert.equal(hasRestoreContext(null), false);
});
