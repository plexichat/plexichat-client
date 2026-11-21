/**
 * Bounded, escape-preserving memo for the forward modal's target-conversation
 * `<option>` markup.
 *
 * `showForwardModal` used to rebuild the whole target list from scratch on
 * every open, re-running `escapeHtml` over every server-controlled DM / channel
 * name. The derivation is pure, so it is memoized here in a fixed-cap LRU
 * cache keyed by a collision-free encoding of *every* input that can affect the
 * output. A hostile or oversized channel list can therefore no longer drive
 * unbounded memory growth (the cache is capped) or force repeated escaping of
 * an unchanged list (warm opens hit the cache).
 *
 * Only already-derived HTML is cached: the full escape chain still runs on
 * every miss, so memoization never bypasses an XSS guard. Keys include every
 * field the markup depends on, so a changed name/id can never return stale
 * markup.
 */
import { escapeHtml } from '../ui/sanitize.js';

/** Hard cap on distinct channel lists retained by the forward modal. */
export const FORWARD_OPTIONS_CACHE_CAP = 64;

/** The bounded LRU cache: key -> derived option markup. */
export const forwardOptionsCache = new Map();

/** Diagnostics: how many derivations actually ran (i.e. cache misses). */
export const forwardOptionComputes = { count: 0 };

function memoDerive(cache, key, compute) {
    if (cache.has(key)) {
        const value = cache.get(key);
        // Refresh recency without changing the (immutable) cached value.
        cache.delete(key);
        cache.set(key, value);
        return value;
    }
    forwardOptionComputes.count += 1;
    const value = compute();
    if (cache.size >= FORWARD_OPTIONS_CACHE_CAP) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, value);
    return value;
}

/** Length-prefixed encoding: two distinct inputs can never share a key. */
function enc(part) {
    const text = String(part == null ? '' : part);
    return text.length + ':' + text;
}

/**
 * Collision-free key covering every value the option markup depends on.
 * DM channels contribute id / name / recipient username; servers contribute
 * id / name; each configured channel contributes its server id, type, id and
 * name. Non-array / missing inputs are treated as empty, matching the builder.
 */
export function forwardOptionsKey(dmChannels, servers, channels) {
    const parts = [];

    const dms = Array.isArray(dmChannels) ? dmChannels : [];
    parts.push('dm' + dms.length);
    dms.forEach((ch) => {
        parts.push(enc(ch && ch.id), enc(ch && ch.name), enc(ch && ch.recipient && ch.recipient.username));
    });

    const srv = Array.isArray(servers) ? servers : [];
    parts.push('srv' + srv.length);
    srv.forEach((s) => {
        parts.push(enc(s && s.id), enc(s && s.name));
    });

    const chans = channels && typeof channels === 'object' ? channels : {};
    const serverIds = Object.keys(chans);
    parts.push('ch' + serverIds.length);
    serverIds.forEach((serverId) => {
        const list = Array.isArray(chans[serverId]) ? chans[serverId] : [];
        parts.push(enc(serverId), 'n' + list.length);
        list.forEach((c) => {
            parts.push(enc(c && c.channel_type), enc(c && c.id), enc(c && c.name));
        });
    });

    return parts.join('|');
}

/**
 * The un-memoized derivation. Exported so tests can pin output parity and so a
 * benchmark can measure the "before" cost against the memoized "after" path.
 * Escaping runs on every value on every call — this is the security invariant
 * the memo must preserve.
 */
export function buildForwardTargetOptionsUncached(dmChannels, servers, channels, escape) {
    const esc = typeof escape === 'function' ? escape : escapeHtml;
    const options = ['<option value="">Select a channel...</option>'];

    const dms = Array.isArray(dmChannels) ? dmChannels : [];
    dms.forEach((ch) => {
        const name = ch.name || (ch.recipient && ch.recipient.username) || 'DM';
        options.push(`<option value="${esc(String(ch.id))}">${esc(name)}</option>`);
    });

    const srv = Array.isArray(servers) ? servers : [];
    const chans = channels && typeof channels === 'object' ? channels : {};
    // Resolve server names through one first-match index built per call. The
    // previous code ran a linear `.find()` for every server bucket that held
    // channels -- O(srv^2) when all buckets are populated, with a hostile
    // channel map able to force that worst case. The index is built lazily on
    // first use so an empty channel map does no extra work, and a malformed
    // server entry still throws at the same point the `.find()` did.
    // First match wins (duplicate ids keep the earlier entry), so the derived
    // markup is byte-identical to the direct-scan path; the index is local to
    // this call, so no other account's server list can leak into this one.
    let serversById = null;
    Object.keys(chans).forEach((serverId) => {
        const list = chans[serverId];
        if (Array.isArray(list) && list.length > 0) {
            if (serversById === null) {
                serversById = new Map();
                for (const s of srv) {
                    const id = String(s.id);
                    if (!serversById.has(id)) serversById.set(id, s);
                }
            }
            const server = serversById.get(String(serverId));
            const serverName = (server && server.name) || 'Server';
            list.filter((c) => c.channel_type === 'text').forEach((ch) => {
                options.push(`<option value="${esc(String(ch.id))}"># ${esc(serverName)} / ${esc(ch.name)}</option>`);
            });
        }
    });

    return options.join('');
}

/**
 * Memoized builder used by the forward modal. The first call for a given input
 * runs the full escaping derivation; later identical calls reuse the cached
 * HTML. The cache is capped with LRU eviction, so a stream of unique channel
 * lists cannot grow memory without limit.
 */
export function buildForwardTargetOptions(dmChannels, servers, channels) {
    const key = forwardOptionsKey(dmChannels, servers, channels);
    return memoDerive(forwardOptionsCache, key, () =>
        buildForwardTargetOptionsUncached(dmChannels, servers, channels, escapeHtml)
    );
}
