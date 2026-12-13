/**
 * Stale-result regression: checkConnection() is async and the Check button
 * stays clickable while a slow probe is in flight. The older probe used to
 * paint its result last, overwriting the newer check's status with stale copy
 * (e.g. a timeout reported as "Disconnected" after a newer check already said
 * "Connected"). Only the newest check may write the indicator now.
 * Scalar/attribute assertions only: no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

// api/index.js may probe the server while it initializes; keep the test off
// the network. checkConnection() itself is driven through stubbed PlexiAPI
// methods below.
globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({}),
});

const { checkConnection } = await import('../../src/js/settings/connection/index.js');
const { PlexiAPI } = await import('../../src/js/api.js');

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

function setupDom() {
    document.body.innerHTML = `
        <div id="connection-indicator"></div>
        <span id="connection-status-text"></span>
        <input id="server-address" value="">
    `;
    return {
        indicator: document.getElementById('connection-indicator'),
        statusText: document.getElementById('connection-status-text'),
    };
}

test('a slow older check cannot overwrite the newer success', async () => {
    const { indicator, statusText } = setupDom();
    const slow = deferred();
    const fast = deferred();
    const responses = [slow.promise, fast.promise];
    PlexiAPI.getHealth = () => responses.shift();
    PlexiAPI.getVersion = async () => ({ version: { string: 'v2' } });

    const first = checkConnection();
    const second = checkConnection();

    fast.resolve({ status: 'ok' });
    await second;
    assert.equal(statusText.textContent, 'Connected - Server version: v2');
    assert.equal(indicator.className, 'status-indicator online');

    // The first probe finally times out: its failure is stale now.
    slow.resolve({ error: { message: 'stale failure' } });
    await first;
    assert.equal(statusText.textContent, 'Connected - Server version: v2',
        'the stale failure does not repaint the status');
    assert.equal(indicator.className, 'status-indicator online',
        'the stale failure does not flip the indicator offline');
});

test('a slow older success cannot clear a newer failure', async () => {
    const { indicator, statusText } = setupDom();
    const slow = deferred();
    const fast = deferred();
    const responses = [slow.promise, fast.promise];
    PlexiAPI.getHealth = () => responses.shift();
    PlexiAPI.getVersion = async () => ({ version: { string: 'v2' } });

    const first = checkConnection();
    const second = checkConnection();

    fast.resolve({ error: { message: 'server unreachable' } });
    await second;
    assert.equal(statusText.textContent, 'Disconnected - server unreachable');
    assert.equal(indicator.className, 'status-indicator offline');

    slow.resolve({ status: 'ok' });
    await first;
    assert.equal(statusText.textContent, 'Disconnected - server unreachable',
        'the stale success does not hide the newer failure');
    assert.equal(indicator.className, 'status-indicator offline');
});
