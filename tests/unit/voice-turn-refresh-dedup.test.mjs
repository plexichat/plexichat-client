// Regression: the periodic TURN/ICE refresh (voice/ui.js) used to issue its own
// raw authenticated GET to /voice/ice-servers while the join path
// (voice/connection.js) already went through the bounded, credential-scoped
// fetchIceConfig dedup. Opening a voice view therefore minted the same TURN
// credentials twice. Assertions are scalar counters only; no DOM deep-diffing.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createUiMethods } from '../../src/js/voice/ui.js';
import {
    fetchIceConfig,
    clearIceConfigCache,
    resetIceConfigStats,
    iceConfigStats,
} from '../../src/js/voice/ice-fetch.js';

const BASE = 'https://chat.example/api/v1';
const TOKEN = 'token-A';
const ICE = { ice_servers: [{ urls: 'stun:stun.example.org:3478' }] };

function harness() {
    clearIceConfigCache();
    resetIceConfigStats();
    const state = {
        calls: 0,
        urls: [],
        timers: [],
    };
    state.fetch = async (url) => {
        state.calls += 1;
        state.urls.push(String(url));
        return { ok: true, json: async () => ICE };
    };
    globalThis.PlexiAPI = { baseUrl: BASE, token: TOKEN };
    globalThis.window = globalThis.window || {};
    globalThis.window.PLEXICHAT_TOKEN = '';
    globalThis.fetch = state.fetch;
    state.realSetInterval = globalThis.setInterval;
    state.realClearInterval = globalThis.clearInterval;
    globalThis.setInterval = (fn, ms) => {
        state.timers.push({ fn, ms });
        return state.timers.length;
    };
    globalThis.clearInterval = () => {};
    return state;
}

function restore(state) {
    globalThis.setInterval = state.realSetInterval;
    globalThis.clearInterval = state.realClearInterval;
}

function vmStub() {
    return { iceServers: [], peerConnections: new Map() };
}

test('the periodic refresh routes through the ICE dedup layer', async () => {
    const h = harness();
    try {
        const ui = createUiMethods();
        const vm = vmStub();
        ui.startTurnRefresh.call(vm);

        assert.equal(h.timers.length, 1, 'exactly one refresh timer installed');
        assert.equal(h.timers[0].ms, 30 * 60 * 1000, 'refresh cadence unchanged');

        await h.timers[0].fn();

        assert.equal(h.calls, 1, 'one network request for the refresh tick');
        assert.equal(iceConfigStats.fetches, 1, 'refresh used fetchIceConfig, not a raw fetch');
        assert.equal(h.urls[0], `${BASE}/voice/ice-servers`, 'same endpoint as the join path');
        assert.equal(vm.iceServers.length, 1, 'sanitized config applied to the voice view');
    } finally {
        restore(h);
    }
});

test('join fetch and refresh tick share one request for the same credential', async () => {
    const h = harness();
    try {
        // Join path: the already-deduped helper.
        await fetchIceConfig({
            baseUrl: BASE,
            token: TOKEN,
            doFetch: (url, options) => globalThis.fetch(url, options),
        });
        assert.equal(h.calls, 1, 'join issued one request');

        // Refresh tick on the voice view: previously a second raw GET.
        const ui = createUiMethods();
        const vm = vmStub();
        ui.startTurnRefresh.call(vm);
        await h.timers[0].fn();

        assert.equal(h.calls, 1, 'join + refresh issue a single network request');
        assert.equal(iceConfigStats.hits, 1, 'refresh hit the bounded memo');
        assert.equal(vm.iceServers.length, 1);
    } finally {
        restore(h);
    }
});
