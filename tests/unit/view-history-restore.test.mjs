/**
 * Back/Forward and duplicate-entry regressions for server/channel navigation.
 *
 * Every selection used to call history.pushState() unconditionally:
 * popstate replay pushed the server URL + a default channel + the target
 * channel, so each Back press manufactured forward entries and Back could
 * never reach the previous view; re-selecting the active channel pushed a
 * duplicate. view-history.js owns the write decision now: no writes while an
 * entry is restored, no duplicate of the view on screen, and a channel
 * auto-selected after its server entry folds into it with replaceState().
 *
 * Exercised against happy-dom's real history stack: scalar state assertions.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';
import {
    createHistoryReplay,
    currentHistoryState,
    currentPathname,
    recordView,
    withHistoryRestore,
} from '../../src/js/app/view-history.js';

function freshWindow(url = 'https://example.test/app') {
    const window = new Window({ url });
    globalThis.window = window;
    globalThis.document = window.document;
    return window;
}

test('a new view pushes one entry with its server/channel state', () => {
    const window = freshWindow();
    const before = window.history.length;

    assert.equal(
        recordView({ server: 's1', channel: 'c1', url: '/app/servers/s1/channels/c1' }),
        'push',
    );
    assert.equal(window.history.length, before + 1);
    assert.equal(window.history.state.server, 's1');
    assert.equal(window.history.state.channel, 'c1');
    assert.equal(currentPathname(), '/app/servers/s1/channels/c1');
});

test('selecting the channel already on screen does not push again', () => {
    const window = freshWindow();
    recordView({ server: 's1', channel: 'c1', url: '/app/servers/s1/channels/c1' });
    const afterFirst = window.history.length;

    // Both the caller-declared active view and the URL match must skip.
    assert.equal(
        recordView({ server: 's1', channel: 'c1', url: '/app/servers/s1/channels/c1', sameView: true }),
        'skip',
    );
    assert.equal(
        recordView({ server: 's1', channel: 'c1', url: '/app/servers/s1/channels/c1' }),
        'skip',
    );
    assert.equal(window.history.length, afterFirst, 'no duplicate entries');
});

test('the active channel check compares ids as strings', () => {
    const window = freshWindow();
    recordView({ server: 42, channel: 99, url: '/app/servers/42/channels/99' });
    const afterFirst = window.history.length;

    assert.equal(
        recordView({ server: '42', channel: '99', url: '/app/servers/42/channels/99', sameView: true }),
        'skip',
    );
    assert.equal(window.history.length, afterFirst);
});

test('a channel auto-selected after its server entry replaces it', () => {
    const window = freshWindow();
    recordView({ server: 's2', url: '/app/servers/s2' });
    const afterServer = window.history.length;

    assert.equal(
        recordView({ server: 's2', channel: 'c2', url: '/app/servers/s2/channels/c2' }),
        'replace',
    );
    assert.equal(window.history.length, afterServer, 'no intermediate server entry');
    assert.equal(window.history.state.server, 's2');
    assert.equal(window.history.state.channel, 'c2');
});

test('the entry on screen gets its missing state without a new entry', () => {
    const window = freshWindow('https://example.test/app/servers/s3/channels/c3');
    const before = window.history.length;
    assert.equal(currentHistoryState(), null);

    assert.equal(
        recordView({ server: 's3', channel: 'c3', url: '/app/servers/s3/channels/c3' }),
        'skip',
    );
    assert.equal(window.history.length, before);
    assert.equal(window.history.state.server, 's3');
    assert.equal(window.history.state.channel, 'c3');
});

test('restoration never writes history entries', async () => {
    const window = freshWindow();
    recordView({ server: 's1', channel: 'c1', url: '/app/servers/s1/channels/c1' });
    const before = window.history.length;
    const path = currentPathname();

    await withHistoryRestore(async () => {
        assert.equal(
            recordView({ server: 's9', channel: 'c9', url: '/app/servers/s9/channels/c9' }),
            'skip',
        );
    });

    assert.equal(window.history.length, before, 'Back/Forward adds no entries');
    assert.equal(currentPathname(), path, 'the restored URL is untouched');
});

test('replays are serialized, coalesced and auto-select free', async () => {
    freshWindow();
    const calls = [];
    let releaseFirst;
    const firstGate = new Promise((resolve) => { releaseFirst = resolve; });
    let serverCalls = 0;
    const replay = createHistoryReplay({
        selectServer: async (serverId, autoSelectDefault) => {
            serverCalls += 1;
            calls.push(`server:${serverId}:${autoSelectDefault}`);
            if (serverCalls === 1) await firstGate;
        },
        selectChannel: async (channelId) => {
            calls.push(`channel:${channelId}`);
        },
    });

    const first = replay({ server: 's1', channel: 'c1' });
    await Promise.resolve();
    assert.deepEqual(calls, ['server:s1:false'], 'one replay at a time');
    // Queue two more while the first is in flight: the newest wins.
    const second = replay({ server: 's2', channel: 'c2' });
    const third = replay({ server: 's3', channel: 'c3' });
    releaseFirst();
    await Promise.all([first, second, third]);

    assert.deepEqual(calls, [
        'server:s1:false',
        'channel:c1',
        'server:s3:false',
        'channel:c3',
    ], 'the superseded s2 replay is skipped, never auto-selected');
});

test('the live navigation modules write history through recordView', () => {
    const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
    const menus = read('../../src/js/modules/servers/parts/server-channels-menus.js');
    const list = read('../../src/js/modules/servers/parts/server-list.js');
    const shell = read('../../src/js/app/listeners-shell.js');

    assert.match(menus, /import \{ recordView \} from '\.\.\/\.\.\/\.\.\/app\/view-history\.js';/);
    assert.match(menus, /recordView\(\{[\s\S]{0,400}?sameView:/);
    assert.doesNotMatch(menus, /history\.pushState\(/);
    assert.match(list, /recordView\(\{/);
    assert.doesNotMatch(list, /history\.pushState\(/);
    assert.match(shell, /createHistoryReplay\(\{/);
    assert.match(shell, /replayHistoryEntry\(\{/);
    assert.doesNotMatch(shell, /window\.selectServer\(server\);/);
});
