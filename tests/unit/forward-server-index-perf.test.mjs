/**
 * Regression for the DM / grouped-channel target list builder.
 *
 * buildForwardTargetOptionsUncached() used to resolve each server bucket's
 * display name with a linear `srv.find((s) => s.id === serverId)`. When the
 * channel map holds many server buckets that is O(srv^2) work, and a hostile
 * channel map can force the worst case. The builder now builds one first-match
 * server index per call: O(srv) to build plus O(1) per bucket.
 *
 * These tests pin that the indexed path is byte-identical to the direct-scan
 * path (including duplicate ids and hostile, server-controlled names), that
 * its id-resolution work stays bounded, that the index is per-call (no stale
 * or cross-account server names), and that every escaping guard is intact.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    buildForwardTargetOptionsUncached,
    buildForwardTargetOptions,
    forwardOptionsCache,
} from '../../src/js/features/forward-options.js';
import { escapeHtml } from '../../src/js/ui/sanitize.js';

const XSS = '"><img src=x onerror="window.__pwned=1">';

/** Reference: the original direct-scan derivation, kept here for parity. */
function referenceDerivation(dmChannels, servers, channels) {
    const esc = escapeHtml;
    const options = ['<option value="">Select a channel...</option>'];
    const dms = Array.isArray(dmChannels) ? dmChannels : [];
    dms.forEach((ch) => {
        const name = ch.name || (ch.recipient && ch.recipient.username) || 'DM';
        options.push(`<option value="${esc(String(ch.id))}">${esc(name)}</option>`);
    });
    const srv = Array.isArray(servers) ? servers : [];
    const chans = channels && typeof channels === 'object' ? channels : {};
    Object.keys(chans).forEach((serverId) => {
        const list = chans[serverId];
        if (Array.isArray(list) && list.length > 0) {
            const server = srv.find((s) => String(s.id) === String(serverId));
            const serverName = (server && server.name) || 'Server';
            list.filter((c) => c.channel_type === 'text').forEach((ch) => {
                options.push(`<option value="${esc(String(ch.id))}"># ${esc(serverName)} / ${esc(ch.name)}</option>`);
            });
        }
    });
    return options.join('');
}

test('indexed target markup is byte-identical to the direct-scan derivation', () => {
    // Duplicate server ids, a group DM, text/voice channels, hostile names and
    // a missing server id all go through both paths.
    const dms = [
        { id: 'dm-1', name: XSS },
        { id: 'dm-2', recipient: { username: 'group <"dm">' } },
    ];
    const servers = [
        { id: 'srv-1', name: 'First <' + XSS },
        { id: 'srv-1', name: 'SECOND (must never win)' },
        { id: 'srv-2', name: XSS },
    ];
    const channels = {
        'srv-1': [
            { id: 'c-1', channel_type: 'text', name: 'general' },
            { id: 'c-2', channel_type: 'voice', name: 'Voice' },
        ],
        'srv-2': [{ id: 'c-3', channel_type: 'text', name: XSS }],
        'missing': [{ id: 'c-4', channel_type: 'text', name: 'orphan' }],
    };

    const indexed = buildForwardTargetOptionsUncached(dms, servers, channels);
    assert.equal(indexed, referenceDerivation(dms, servers, channels));
    // First-match semantics: duplicate srv-1 keeps the earlier name.
    assert.ok(indexed.includes('First &lt;'));
    assert.ok(!indexed.includes('SECOND'));
    // A bucket with no matching server keeps the old "Server" fallback.
    assert.ok(indexed.includes('# Server / orphan'));
});

test('server-id resolution work is O(srv), not O(srv^2)', () => {
    const SERVERS = 200;
    let idReads = 0;
    const servers = Array.from({ length: SERVERS }, (_, i) => {
        const s = { name: 'Server ' + i };
        // Counting getter: the linear .find() reads s.id on every scanned
        // entry, so the old path touches it SERVERS*(SERVERS+1)/2 times.
        Object.defineProperty(s, 'id', {
            get() { idReads += 1; return 'srv-' + i; },
            enumerable: true,
        });
        return s;
    });
    const channels = {};
    for (let i = 0; i < SERVERS; i += 1) {
        channels['srv-' + i] = [{ id: 'c-' + i, channel_type: 'text', name: 'general' }];
    }

    const out = buildForwardTargetOptionsUncached([], servers, channels);
    assert.ok(out.length > SERVERS * 10, 'all buckets were rendered');
    assert.ok(
        idReads <= SERVERS * 2,
        `expected one id read per server, saw ${idReads} for ${SERVERS} servers (direct scan would read ~${SERVERS * (SERVERS + 1) / 2})`,
    );
});

test('the index is per call: no stale or cross-account server names', () => {
    const channels = { 'srv-1': [{ id: 'c-1', channel_type: 'text', name: 'general' }] };
    const alice = buildForwardTargetOptionsUncached([], [{ id: 'srv-1', name: 'Alice' }], channels);
    const bob = buildForwardTargetOptionsUncached([], [{ id: 'srv-1', name: 'Bob' }], channels);

    assert.ok(alice.includes('# Alice /'));
    assert.ok(bob.includes('# Bob /'));
    assert.ok(!bob.includes('# Alice /'), 'account B never inherits account A names');

    // The memoized path keys on the server list too: a changed account gets a
    // fresh derivation instead of the previous account's cached markup.
    forwardOptionsCache.clear();
    const first = buildForwardTargetOptions([], [{ id: 'srv-1', name: 'Alice' }], channels);
    const second = buildForwardTargetOptions([], [{ id: 'srv-1', name: 'Bob' }], channels);
    assert.notEqual(first, second);
    assert.ok(second.includes('# Bob /'));
});

test('escaping is unchanged on the indexed path', () => {
    const html = buildForwardTargetOptionsUncached(
        [{ id: XSS, name: XSS }],
        [{ id: 'srv-1', name: XSS }],
        { 'srv-1': [{ id: 'c-1', channel_type: 'text', name: XSS }] },
    );
    assert.ok(!/<img\b/i.test(html), 'no live element from a server-controlled name');
    assert.ok(!/<script\b/i.test(html), 'no live script element');
    assert.ok(html.includes('&lt;img'), 'angle brackets still escaped');
    assert.ok(html.includes('&quot;'), 'attribute quotes still escaped');
    assert.ok(html.includes('value="&quot;&gt;&lt;img'), 'hostile ids stay escaped attribute text');
});
