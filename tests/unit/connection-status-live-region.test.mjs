/**
 * A11y regression: checkConnection() rewrote #connection-status-text silently
 * ("Checking..." / "Disconnected - ..." / "Connected - Server version: ..."),
 * so screen-reader users were never told whether the connection check
 * succeeded or failed. The status copy now mirrors into a persistent,
 * visually-hidden polite live region. Assertions are scalar / boolean only
 * (no happy-dom DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const {
    announceConnectionStatus,
    clearConnectionStatus,
    syncConnectionStatusLiveOwner,
    CONNECTION_LIVE_REGION_ID,
} = await import('../../src/js/settings/connection/live-status.js');

function setup() {
    document.body.innerHTML = '<span id="connection-status-text">Checking...</span>';
}

function liveRegion() {
    return document.getElementById(CONNECTION_LIVE_REGION_ID);
}

test('connection status is mirrored into a persistent polite live region', () => {
    setup();
    announceConnectionStatus('Connected - Server version: v1.2.3');

    const region = liveRegion();
    assert.ok(region, 'live region exists');
    assert.equal(region.getAttribute('role'), 'status');
    assert.equal(region.getAttribute('aria-live'), 'polite');
    assert.equal(region.getAttribute('aria-atomic'), 'true');
    assert.equal(region.classList.contains('pcx-sr-only'), true, 'visually hidden, no restyle');
    assert.equal(region.textContent.indexOf('Connected') !== -1, true);
    assert.equal(region.textContent.indexOf('v1.2.3') !== -1, true);

    // The visible status text is still the element checkConnection() owns;
    // the mirror never hijacks or restyles it (no behaviour regression).
    const visible = document.getElementById('connection-status-text');
    assert.equal(visible.textContent, 'Checking...');
});

test('live region tracks status changes and dedupes identical copy', () => {
    setup();
    announceConnectionStatus('Checking...');
    const region = liveRegion();
    const first = region.textContent;

    announceConnectionStatus('Checking...');
    assert.equal(region.textContent, first, 'repeat announcement does not change the region');

    announceConnectionStatus('Disconnected - Connection failed');
    assert.equal(region.textContent.indexOf('Disconnected') !== -1, true, 'failure is announced');
    assert.equal(document.querySelectorAll(`#${CONNECTION_LIVE_REGION_ID}`).length, 1,
        'a single persistent region is reused');
});

test('account switch clears the connection live region (no cross-account leakage)', () => {
    setup();
    syncConnectionStatusLiveOwner('user-a');
    announceConnectionStatus('Connected - Server version: v1.2.3');
    assert.equal(liveRegion().textContent.indexOf('Connected') !== -1, true);

    syncConnectionStatusLiveOwner('user-b');
    assert.equal(liveRegion().textContent === '', true, 'previous account status cleared on switch');

    clearConnectionStatus();
    assert.equal(liveRegion().textContent === '', true, 'explicit clear empties the region');
});
