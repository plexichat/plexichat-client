// Regression: the invite code is a capability -- possessing it authorizes
// joining the server -- and it is the final path segment of every redeem,
// probe and revoke request (/channels/invites/{code}). request() logs its
// endpoint on network errors, retries, 429s and auth refusals, the rate-limit
// modal renders it, and telemetry buffers it for a later flush. safeLogEndpoint()
// masks the webhook, push and interaction token segments but left the invite
// code in cleartext, so a failed join handed the capability to the console and
// to the telemetry sink (CWE-532). Both redactors must mask it. Scalar/string
// assertions only - no DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: win.navigator, configurable: true });

const { safeLogEndpoint } = await import('../../src/js/api/core.js');

const INVITE_CODE = 'inv_sec_9cE1fZ2vN7qR4tY8uI0oP3aS';

test('invite code in the redeem path is masked before logging', () => {
    const logged = safeLogEndpoint(`/channels/invites/${INVITE_CODE}`);
    assert.equal(logged.includes(INVITE_CODE), false, 'raw invite code leaked into log string');
    assert.equal(logged, '/channels/invites/[REDACTED]');
});

test('invite code is masked on the probe and revoke paths too, with query and fragment', () => {
    for (const suffix of ['', '?wait=true', '#frag']) {
        const logged = safeLogEndpoint(`/channels/invites/${INVITE_CODE}${suffix}`);
        assert.equal(logged.includes(INVITE_CODE), false, `raw invite code leaked with suffix ${suffix}`);
        assert.equal(logged, '/channels/invites/[REDACTED]');
    }
});

test('unrelated channel paths are not over-masked', () => {
    // The channel-scoped create endpoint takes an id, not an invite code.
    assert.equal(safeLogEndpoint('/channels/42/invites'), '/channels/42/invites');
    assert.equal(safeLogEndpoint('/servers/9/invites'), '/servers/9/invites');
});

// Telemetry keeps its own copy of the redaction rule (it flushes the buffered
// endpoint to /telemetry/response-times), so a redeem error recorded there
// must be masked by the same rule. The module is a classic script, loaded the
// way the existing telemetry test loads it.
const telemetrySrc = fs.readFileSync(
    new URL('../../src/js/telemetry.js', import.meta.url),
    'utf8',
);

function loadTelemetry() {
    const window = new Window();
    const { localStorage } = window;
    localStorage.setItem('plexichat-telemetry-enabled', 'true');

    const PlexiAPI = {
        baseUrl: 'https://chat.example.invalid',
        token: null,
        accessToken: null,
        async request() { return {}; },
    };
    const run = new Function(
        'window', 'localStorage', 'performance', 'PlexiAPI', 'setInterval',
        telemetrySrc,
    );
    run(window, localStorage, { now: () => 0 }, PlexiAPI, () => 1);
    const telemetry = window.PlexiTelemetry;
    telemetry.stopFlushTimer();
    return telemetry;
}

test('telemetry record() masks the invite code before buffering the endpoint', () => {
    const telemetry = loadTelemetry();
    telemetry.record(`/channels/invites/${INVITE_CODE}?wait=true`, 'POST', 12, 429);
    assert.equal(telemetry.buffer.length, 1);
    assert.equal(telemetry.buffer[0].endpoint.includes(INVITE_CODE), false, 'raw invite code reached the telemetry buffer');
    assert.equal(telemetry.buffer[0].endpoint, '/channels/invites/[REDACTED]');
});
