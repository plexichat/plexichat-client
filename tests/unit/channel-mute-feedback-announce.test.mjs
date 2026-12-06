// Regression: the per-channel mute control was silent. `muteChannel` /
// `unmuteChannel` swallowed localStorage failures (console-only), left the
// in-memory mute set showing the new state, and never announced an outcome;
// there was no way to expose the pressed state to assistive tech either.
// Plain stubs + scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

const toasts = [];
const store = new Map();
let failWrites = false;

globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => {
        if (failWrites) throw new Error('storage quota exceeded');
        store.set(key, String(value));
    },
    removeItem: (key) => store.delete(key),
};
globalThis.window = {
    AppState: { currentUser: { id: 'user-1' } },
    showToast: (message, type) => toasts.push({ message: String(message), type }),
    addEventListener() {},
};
globalThis.AppState = globalThis.window.AppState;
globalThis.document = {
    getElementById: () => null,
    addEventListener() {},
    querySelectorAll: () => [],
};
// The manager singleton must still be installed; skip auto-init side effects.
globalThis.window.PLEXICHAT_NOTIFICATIONS_READY = true;

await import('../../src/js/notifications.js');
const manager = globalThis.window.NotificationManager;
assert.ok(manager, 'NotificationManager singleton is installed');

function makeControl() {
    return {
        attrs: Object.create(null),
        setAttribute(name, value) { this.attrs[name] = String(value); },
    };
}

function reset() {
    manager.mutedChannels = new Set();
    manager.mutedChannelUntil = {};
    store.clear();
    toasts.length = 0;
    failWrites = false;
}

test('toggling a channel mute exposes its pressed state to assistive tech', () => {
    reset();
    const control = makeControl();
    manager.toggleChannelMute('channel-1', control);
    assert.equal(control.attrs['aria-pressed'], 'true', 'muted control announces pressed=true');
    assert.match(control.attrs['aria-label'], /^Unmute /, 'name reflects the muted state');
    manager.toggleChannelMute('channel-1', control);
    assert.equal(control.attrs['aria-pressed'], 'false', 'unmuted control announces pressed=false');
    assert.match(control.attrs['aria-label'], /^Mute /, 'name reflects the unmuted state');
});

test('a successful mute toggle is announced as success', () => {
    reset();
    manager.toggleChannelMute('channel-2', makeControl());
    assert.equal(
        toasts.some((t) => t.type === 'success' && t.message.includes('muted')),
        true,
        'the user is told the mute was saved',
    );
    assert.equal(toasts.some((t) => t.type === 'error'), false, 'no failure toast on success');
});

test('a refused mute save is announced and does not silently keep the new state', () => {
    reset();
    failWrites = true;
    const control = makeControl();
    const applied = manager.toggleChannelMute('channel-3', control);
    assert.equal(applied, false, 'the mute is not reported as applied');
    assert.equal(manager.isChannelMuted('channel-3'), false, 'the in-memory mute is reverted');
    assert.equal(control.attrs['aria-pressed'], 'false', 'the AT state is reverted too');
    assert.equal(
        toasts.some((t) => t.type === 'error' && t.message.includes('could not be saved')),
        true,
        'the failed save is announced instead of being silent',
    );
    assert.equal(toasts.some((t) => t.type === 'success'), false, 'no success claimed on failure');
});

test('a refused unmute save is announced and restores the muted state', () => {
    reset();
    const control = makeControl();
    manager.muteChannel('channel-4');
    assert.equal(manager.isChannelMuted('channel-4'), true, 'seeded mute persisted');
    failWrites = true;
    toasts.length = 0;
    const applied = manager.toggleChannelMute('channel-4', control);
    assert.equal(applied, true, 'unmute is not reported as applied');
    assert.equal(manager.isChannelMuted('channel-4'), true, 'the mute is restored');
    assert.equal(control.attrs['aria-pressed'], 'true', 'the AT state is restored');
    assert.equal(
        toasts.some((t) => t.type === 'error' && t.message.includes('could not be saved')),
        true,
        'the failed unmute is announced',
    );
});

test('a timed mute records its expiry and lapses after it', () => {
    reset();
    const until = Date.now() + 15 * 60000;
    manager.muteChannel('timed-1', until);
    assert.equal(manager.isChannelMuted('timed-1'), true);
    assert.equal(manager.getChannelMutedUntil('timed-1'), until);

    manager.mutedChannelUntil['timed-1'] = Date.now() - 1;
    assert.equal(manager.isChannelMuted('timed-1'), false, 'expired mute no longer suppresses');
    assert.equal(manager.getChannelMutedUntil('timed-1'), null, 'lapsed expiry is dropped');
});

test('syncChannelMute mirrors server state silently and rejects expired mutes', () => {
    reset();
    const until = Date.now() + 3600000;
    assert.equal(manager.syncChannelMute('timed-2', true, until), true);
    assert.equal(manager.isChannelMuted('timed-2'), true);
    assert.equal(manager.getChannelMutedUntil('timed-2'), until);
    assert.equal(toasts.length, 0, 'syncing server state announces nothing');

    assert.equal(manager.syncChannelMute('timed-3', true, Date.now() - 1000), false);
    assert.equal(manager.isChannelMuted('timed-3'), false);

    assert.equal(manager.syncChannelMute('timed-2', false, null), false);
    assert.equal(manager.isChannelMuted('timed-2'), false);
    assert.equal(manager.getChannelMutedUntil('timed-2'), null);
});
