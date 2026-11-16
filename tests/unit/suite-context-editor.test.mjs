import test from 'node:test';
import assert from 'node:assert/strict';

import {
    applyContextEdit,
    formatContextEdit,
    parseContextEdit,
    sanitizeContextPart,
} from '../../src/js/suite/shared/context-restore.js';

test('sanitizeContextPart accepts safe ids and rejects injection-ish values', () => {
    assert.equal(sanitizeContextPart('  #general '), 'general');
    assert.equal(sanitizeContextPart('srv-42'), 'srv-42');
    assert.equal(sanitizeContextPart('../etc/passwd'), '');
    assert.equal(sanitizeContextPart('a b'), '');
    assert.equal(sanitizeContextPart(null), '');
});

test('parseContextEdit understands both editor formats', () => {
    assert.deepEqual(parseContextEdit('42/99'), { serverId: '42', channelId: '99' });
    assert.deepEqual(parseContextEdit(' #general on Acme '), {
        serverId: 'Acme', channelId: 'general',
    });
    assert.deepEqual(parseContextEdit('#general'), { serverId: '', channelId: 'general' });
    assert.deepEqual(parseContextEdit('42'), { serverId: '42', channelId: '' });
    assert.deepEqual(parseContextEdit(''), { serverId: '', channelId: '' });
    assert.deepEqual(parseContextEdit('<script>/99'), { serverId: '', channelId: '99' });
});

test('formatContextEdit round-trips through parseContextEdit', () => {
    const route = { serverId: '42', channelId: '99', conversationId: null };
    const text = formatContextEdit(route);
    assert.equal(text, '42/99');
    assert.deepEqual(parseContextEdit(text), { serverId: '42', channelId: '99' });
    assert.equal(formatContextEdit({ conversationId: '7' }), '#7');
    assert.equal(formatContextEdit(null), '');
});

test('applyContextEdit produces a clean route without mutating the original', () => {
    const route = { appId: 'plexisum', serverId: '1', channelId: '2', conversationId: '3' };
    const next = applyContextEdit(route, parseContextEdit('42/99'));
    assert.deepEqual(next, {
        appId: 'plexisum', serverId: '42', channelId: '99', conversationId: null,
    });
    assert.deepEqual(route, { appId: 'plexisum', serverId: '1', channelId: '2', conversationId: '3' });
});
