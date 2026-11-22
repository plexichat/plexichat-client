import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// live-update.js reads `window`/`document` and a bare `AppState` global at
// import time, so install the happy-dom globals and a fresh state first.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

function freshState() {
    return {
        currentUser: null,
        currentServer: null,
        servers: [],
        channels: {},
        roles: {},
        bans: {},
        invites: {},
        webhooks: {},
        threads: {},
        relationships: [],
    };
}

globalThis.AppState = freshState();
await import('../../src/js/live-update.js');
const LiveUpdate = window.LiveUpdate;

// Gateway frames are attacker-influenced in *count*: a malicious/compromised
// gateway (or a replayed/buggy event stream) can emit an unlimited number of
// CREATE/ADD dispatches. Each handler below caches the payload in a long-lived
// AppState bucket keyed by a server/parent id. Without a bound, the arrays grow
// without limit (memory exhaustion) and every subsequent findIndex/some scan
// is O(n) (quadratic total work). THREAD_CREATE was the worst offender: it had
// no de-duplication at all, so even duplicate ids grew the cache forever.

test('repeated THREAD_CREATE for the same id does not grow the cache without bound', () => {
    globalThis.AppState = freshState();
    for (let i = 0; i < 5000; i += 1) {
        LiveUpdate.handleGateway('THREAD_CREATE', { id: 'same-thread', parent_id: 'parent-1', name: 't' });
    }
    const list = AppState.threads['parent-1'];
    assert.ok(Array.isArray(list), 'thread bucket should exist');
    assert.equal(list.length, 1, 'duplicate CREATE must replace, not accumulate');
    assert.equal(list[0].name, 't');
});

test('each gateway cache bucket is capped even for unique ids', () => {
    globalThis.AppState = freshState();
    const events = [
        ['GUILD_ROLE_CREATE', (id) => ({ guild_id: 'g', role: { id, name: 'r' } }), 'roles', 'g'],
        ['GUILD_BAN_ADD', (id) => ({ guild_id: 'g', user_id: id }), 'bans', 'g'],
        ['INVITE_CREATE', (id) => ({ guild_id: 'g', invite: { code: id } }), 'invites', 'g'],
        ['THREAD_CREATE', (id) => ({ parent_id: 'p', id }), 'threads', 'p'],
    ];
    for (const [event, make, mapKey, bucketKey] of events) {
        for (let i = 0; i < 1000; i += 1) {
            LiveUpdate.handleGateway(event, make(String(i)));
        }
        const list = AppState[mapKey][bucketKey];
        assert.ok(Array.isArray(list), `${mapKey} bucket should exist`);
        assert.ok(list.length <= 200, `${mapKey} bucket grew past its cap: ${list.length}`);
    }
});

test('a flood of unique cache keys cannot create an unbounded number of buckets', () => {
    globalThis.AppState = freshState();
    for (let i = 0; i < 1000; i += 1) {
        LiveUpdate.handleGateway('GUILD_ROLE_CREATE', {
            guild_id: 'guild-' + i,
            role: { id: '1', name: 'r' },
        });
    }
    assert.ok(Object.keys(AppState.roles).length <= 256,
        'role cache created too many buckets: ' + Object.keys(AppState.roles).length);
});

test('a single legitimate event still caches normally', () => {
    globalThis.AppState = freshState();
    LiveUpdate.handleGateway('GUILD_ROLE_CREATE', { guild_id: 'g', role: { id: '1', name: 'mods' } });
    assert.equal(AppState.roles['g'].length, 1);
    LiveUpdate.handleGateway('THREAD_CREATE', { parent_id: 'p', id: '99', name: 'thread' });
    assert.equal(AppState.threads['p'].length, 1);
});
