// Regression tests for the PlexiFeatures surface.
//
// Three entry points into src/js/features were silently broken:
//
//  1. The `PlexiFeatures` object never carried the thread handlers that its own
//     DOM wiring calls. `#threads-btn` invoked `PlexiFeatures.showThreadsPane()`
//     (a TypeError) and the channel-switch wrapper invoked
//     `PlexiFeatures.fetchThreadsForChannel(cid)` inside an empty `catch {}`,
//     so the thread drawer never prefetched and nothing was logged.
//  2. The message context menu dropped its bookmark row while bookmarks.js
//     still tells the user "Right-click a message to bookmark it", leaving
//     addBookmarkFromMessage unreachable.
//  3. `Ctrl+Shift+B` / `Ctrl+Shift+S` were removed on the (false) premise that
//     the server had no bookmarks/scheduled-messages endpoints. It does:
//     src/api/routes/features/__init__.py mounts them under /api/v1/features.
//
// Separately, scheduled.js divided the user's chosen date by 1000 before
// posting it. The route stores scheduled_at in epoch milliseconds and
// validates it against now + 60_000 ms, so a seconds value always compared as
// 1970 and every schedule was refused with "must be at least 1 minute in the
// future" no matter how far ahead the user picked.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
Object.defineProperty(window, 'innerHeight', { value: 720, configurable: true });
window.escapeHtml = (value) => String(value ?? '');
window.escapeAttribute = (value) => String(value ?? '');

await import('../../src/js/features/index.js');
const PlexiFeatures = window.PlexiFeatures;
assert.ok(PlexiFeatures, 'importing features/index.js creates window.PlexiFeatures');

/** Fire a chord on the document and record the shortcut that ran. */
function press(key) {
    const calls = [];
    PlexiFeatures.showBookmarksModal = () => calls.push('bookmarks');
    PlexiFeatures.showScheduledMessagesModal = () => calls.push('scheduled');
    PlexiFeatures.showEditProfileModal = () => calls.push('profile');
    document.dispatchEvent(
        new window.KeyboardEvent('keydown', {
            key,
            ctrlKey: true,
            shiftKey: true,
            cancelable: true,
            bubbles: true,
        }),
    );
    return calls;
}

test('the DOM handlers PlexiFeatures calls are actually on the object', () => {
    for (const name of [
        'showThreadsPane', // #threads-btn click
        'fetchThreadsForChannel', // selectChannel wrapper
        'showBookmarksModal', // #bookmarks-btn click / Ctrl+Shift+B
        'showScheduledMessagesModal', // #scheduled-btn click / Ctrl+Shift+S
        'addBookmarkFromMessage', // message context menu
    ]) {
        assert.equal(
            typeof PlexiFeatures[name],
            'function',
            `PlexiFeatures.${name} must be a function, not ${typeof PlexiFeatures[name]}`,
        );
    }
});

test('the channel-switch wrapper prefetches threads instead of swallowing a TypeError', async () => {
    // index.js wraps window.selectChannel so a channel switch prefetches the
    // thread drawer. The wrapper calls PlexiFeatures.fetchThreadsForChannel
    // inside an empty `catch {}`, so a handler that is not on the object is a
    // TypeError nobody sees and the drawer never primes. Drive the real
    // handler end to end and observe the API call it makes.
    const seen = [];
    globalThis.AppState = { currentChannel: null, channels: {}, servers: [], threads: {} };
    globalThis.PlexiAPI = {
        listChannelThreads: async (cid) => {
            seen.push(cid);
            return [];
        },
    };
    const original = window.selectChannel;
    window.selectChannel = async (cid) => `original:${cid}`;
    document.dispatchEvent(new window.Event('DOMContentLoaded', { bubbles: true }));

    const wrapper = window.selectChannel;
    assert.notEqual(
        wrapper,
        original,
        'the features module wraps window.selectChannel to prefetch threads',
    );

    try {
        const result = await wrapper(42);
        assert.equal(result, 'original:42', 'the wrapper still returns the original result');
        assert.deepEqual(
            seen,
            [42],
            'switching channel 42 primes the thread cache for channel 42',
        );
    } finally {
        delete globalThis.AppState;
        delete globalThis.PlexiAPI;
        window.selectChannel = original;
    }
});

test('Ctrl+Shift+B / Ctrl+Shift+S reach the implemented features', () => {
    assert.deepEqual(press('B'), ['bookmarks']);
    assert.deepEqual(press('S'), ['scheduled']);
    assert.deepEqual(press('P'), ['profile']);
    assert.deepEqual(press('A'), [], 'an unrelated chord is left alone');
});

test('the message context menu still offers a bookmark row', () => {
    const labels = PlexiFeatures.getMessageContextMenuItems({ id: 1 }).map((i) => i.action);
    assert.ok(
        labels.includes('bookmark'),
        `a bookmark entry point exists (got: ${labels.join(', ')})`,
    );
});

test('the tools menu ships the buttons the DOM wiring wires up', () => {
    const html = fs.readFileSync(
        new URL('../../src/app.html', import.meta.url),
        'utf8',
    );
    for (const id of ['bookmarks-btn', 'scheduled-btn']) {
        assert.ok(
            html.includes(`id="${id}"`),
            `src/app.html emits #${id} so the click handler has something to wire`,
        );
    }
});

test('scheduled.js posts epoch milliseconds, matching the route validation', () => {
    const source = fs.readFileSync(
        new URL('../../src/js/features/scheduled.js', import.meta.url),
        'utf8',
    );
    // The date/time inputs are turned into one instant and posted unchanged.
    assert.match(
        source,
        /const scheduledAt = new Date\(`\$\{dateVal\}T\$\{timeVal\}`\)\.getTime\(\);/,
        'the selected date is posted as epoch milliseconds',
    );
    assert.doesNotMatch(source, /getTime\(\)\s*\/\s*1000/, 'no seconds conversion survives');
    // Client-side bounds mirror the server's MIN/MAX_SCHEDULE_AHEAD_MS, so a
    // time that cannot be accepted never reaches the API (and vice versa).
    assert.match(
        source,
        /if \(scheduledAt < now \+ MIN_SCHEDULE_AHEAD_MS\)/,
        'the minimum-ahead guard compares milliseconds with milliseconds',
    );
    assert.match(
        source,
        /if \(scheduledAt > now \+ MAX_SCHEDULE_AHEAD_MS\)/,
        'the maximum-ahead guard compares milliseconds with milliseconds',
    );
});
