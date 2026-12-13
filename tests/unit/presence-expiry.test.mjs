/**
 * Custom-status expiry: the client-side timer helper and its wiring.
 *
 * The server includes a custom status's absolute expiry in presence
 * payloads; an already-open client must clear the displayed status at that
 * instant instead of waiting for a reload. Assertions stay scalar only: the
 * helper is exercised with injected fake timers, and the wiring checks are
 * plain source/attribute reads (no happy-dom DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    isCustomStatusExpired,
    clearPresenceExpiry,
    schedulePresenceExpiry,
} from '../../src/js/presence-expiry.js';

function readSource(relativePath) {
    return readFileSync(new URL(`../../${relativePath}`, import.meta.url), 'utf8');
}

function fakeTimers() {
    let nextId = 1;
    const pending = new Map();
    return {
        setTimeout(fn, ms) {
            const id = nextId++;
            pending.set(id, { fn, ms });
            return id;
        },
        clearTimeout(id) {
            pending.delete(id);
        },
        runAll() {
            for (const [id, entry] of [...pending.entries()]) {
                pending.delete(id);
                entry.fn();
            }
        },
        pending,
    };
}

test('isCustomStatusExpired only trusts a positive finite timestamp', () => {
    assert.equal(isCustomStatusExpired(null), false);
    assert.equal(isCustomStatusExpired(undefined), false);
    assert.equal(isCustomStatusExpired(0), false);
    assert.equal(isCustomStatusExpired('not-a-number'), false);
    assert.equal(isCustomStatusExpired(2000, 1000), false);
    assert.equal(isCustomStatusExpired(1000, 1000), true);
    assert.equal(isCustomStatusExpired(999, 1000), true);
});

test('schedulePresenceExpiry schedules the remaining delay', () => {
    const timers = fakeTimers();
    let fired = 0;
    const scheduled = schedulePresenceExpiry('user-1', 5000, () => { fired += 1; }, {
        now: () => 1000,
        setTimeout: timers.setTimeout,
        clearTimeout: timers.clearTimeout,
    });

    assert.equal(scheduled, true);
    assert.equal(timers.pending.size, 1);
    assert.equal([...timers.pending.values()][0].ms, 4000);

    timers.runAll();
    assert.equal(fired, 1);
    assert.equal(timers.pending.size, 0);
});

test('a newer expiry for the same user replaces the pending timer', () => {
    const timers = fakeTimers();
    const fired = [];
    const options = {
        now: () => 1000,
        setTimeout: timers.setTimeout,
        clearTimeout: timers.clearTimeout,
    };
    schedulePresenceExpiry('user-2', 5000, () => fired.push('old'), options);
    schedulePresenceExpiry('user-2', 9000, () => fired.push('new'), options);

    assert.equal(timers.pending.size, 1);
    timers.runAll();
    assert.deepEqual(fired, ['new']);
});

test('clearPresenceExpiry cancels a pending callback', () => {
    const timers = fakeTimers();
    let fired = 0;
    schedulePresenceExpiry('user-3', 5000, () => { fired += 1; }, {
        now: () => 1000,
        setTimeout: timers.setTimeout,
        clearTimeout: timers.clearTimeout,
    });

    clearPresenceExpiry('user-3');
    assert.equal(timers.pending.size, 0);
    timers.runAll();
    assert.equal(fired, 0);
});

test('an already-past expiry still fires asynchronously on the next tick', () => {
    const timers = fakeTimers();
    let fired = 0;
    schedulePresenceExpiry('user-4', 500, () => { fired += 1; }, {
        now: () => 1000,
        setTimeout: timers.setTimeout,
        clearTimeout: timers.clearTimeout,
    });

    assert.equal([...timers.pending.values()][0].ms, 0);
    assert.equal(fired, 0);
    timers.runAll();
    assert.equal(fired, 1);
});

test('a missing or invalid expiry schedules nothing', () => {
    const timers = fakeTimers();
    const options = {
        now: () => 1000,
        setTimeout: timers.setTimeout,
        clearTimeout: timers.clearTimeout,
    };
    assert.equal(schedulePresenceExpiry('user-5', null, () => {}, options), false);
    assert.equal(schedulePresenceExpiry('user-5', 'soon', () => {}, options), false);
    assert.equal(schedulePresenceExpiry('user-5', -1, () => {}, options), false);
    assert.equal(timers.pending.size, 0);
});

test('the settings page exposes the duration control beside the status input', () => {
    const html = readSource('src/settings.html');
    assert.match(html, /id="custom-status-expiry"/);
    assert.match(html, /<label for="custom-status-expiry">/);
    for (const token of ['30m', '1h', '4h', '8h', '1d', '7d']) {
        assert.ok(
            html.includes(`<option value="${token}">`),
            `duration option ${token} is offered`
        );
    }
});

test('the status form forwards the selected duration to REST and gateway calls', () => {
    const source = readSource('src/js/settings/profile/status.js');
    assert.match(source, /custom-status-expiry/);
    assert.match(source, /updatePresence\([\s\S]{0,240}customStatusExpiry[\s\S]{0,40}\)/);
    assert.match(source, /WebSocketManager\.updatePresence\([\s\S]{0,240}customStatusExpiry[\s\S]{0,40}\)/);
});

test('the API and gateway payloads carry the expiry token', () => {
    assert.match(
        readSource('src/js/api/users.js'),
        /data\.custom_status_expiry = customStatusExpiry/
    );
    assert.match(
        readSource('src/js/websocket.js'),
        /d\.custom_status_expiry = customStatusExpiry/
    );
});

test('presence events schedule expiry clearing and render expiry-aware statuses', () => {
    const events = readSource('src/js/friends/events/index.js');
    assert.match(events, /schedulePresenceExpiry/);
    assert.match(events, /custom_status_expires_at/);

    assert.match(
        readSource('src/js/websocket-dispatch.js'),
        /custom_status_expires_at/
    );
    assert.match(
        readSource('src/js/friends/lists/friends.js'),
        /isCustomStatusExpired/
    );
});
