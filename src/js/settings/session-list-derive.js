/**
 * Bounded, fingerprint-keyed memo for the settings sessions-list derivation.
 *
 * loadSessions() rebuilds `#sessions-list` from scratch on every load: initial
 * load, revoke-one, revoke-all and account re-entry all call it again. For
 * every session row it re-derived the same pure values — the device name from
 * the user-agent string (a dozen substring probes), the IP label and the
 * formatted "last active" timestamp. None of that touches the DOM, yet a
 * burst of renders re-ran it against an unchanged session list.
 *
 * The row model is now derived once per unique list and kept in a bounded LRU.
 * The key is a fingerprint of every session field the renderer reads, so an
 * add/remove/edit/reorder always misses and rebuilds fresh values; a stale row
 * can never be served. The cap keeps a hostile/oversized session response from
 * pinning unbounded memory. This is also the single shared implementation for
 * both settings surfaces that previously duplicated the derivation inline.
 *
 * @module settings/session-list-derive
 */

import { parseUserAgent, formatDate } from './utils.js';

/** Maximum number of derived session-list models retained by the memo. */
export const SESSION_LIST_MODEL_CACHE_CAP = 32;

/** Exported so tests can assert the cap and force a clean slate. */
export const sessionListModelCache = new Map();

/** Diagnostics: how many full derivations actually ran (i.e. cache misses). */
export const sessionListModelComputes = { count: 0 };

/* ---- fingerprint -------------------------------------------------------- */

function _mix(h, code) {
    return Math.imul(h ^ code, 16777619) >>> 0;
}

function _mixField(h, value) {
    const str = String(value ?? '');
    h = _mix(h, str.length);
    for (let i = 0; i < str.length; i += 1) h = _mix(h, str.charCodeAt(i));
    return _mix(h, 0x1f); // field separator
}

/**
 * Build a collision-resistant key from every session field that can affect a
 * rendered row. Two independent 32-bit lanes give a ~64-bit key; fields are
 * length-prefixed so distinct values cannot concatenate to the same stream.
 * Objects are projected field-by-field (not keyed on reference identity)
 * because the app both mutates entries in place and replaces the array
 * wholesale between renders.
 *
 * @param {unknown} sessions - Raw session entries.
 * @returns {string} fingerprint unique to these inputs.
 */
export function deriveSessionListFingerprint(sessions) {
    const list = Array.isArray(sessions) ? sessions : [];
    let a = 0x811c9dc5;
    let b = 0x01000193;
    a = _mix(a, list.length);
    b = _mix(b, list.length);
    for (const s of list) {
        if (!s || typeof s !== 'object') {
            a = _mix(a, 0x7e);
            b = _mix(b, 0x7e);
            continue;
        }
        a = _mixField(a, s.id);
        a = _mixField(a, s.current);
        a = _mixField(a, s.user_agent);
        a = _mixField(a, s.device);
        a = _mixField(a, s.ip_address);
        a = _mixField(a, s.ip);
        a = _mixField(a, s.last_activity);
        a = _mixField(a, s.last_used);
        // Second lane hashes the fields in reverse order to dilute collisions.
        b = _mixField(b, s.last_used);
        b = _mixField(b, s.last_activity);
        b = _mixField(b, s.ip);
        b = _mixField(b, s.ip_address);
        b = _mixField(b, s.device);
        b = _mixField(b, s.user_agent);
        b = _mixField(b, s.current);
        b = _mixField(b, s.id);
    }
    return `${a.toString(36)}:${b.toString(36)}`;
}

/* ---- pure derivation ---------------------------------------------------- */

/**
 * Pure derivation of the session-list row model. Kept separate from the memo
 * so the computation is directly testable and so a cache miss still runs
 * exactly the same guards the inline renderer used to run. The renderer keeps
 * ownership of HTML escaping; this function only produces display values.
 *
 * @param {unknown} sessions - Raw session entries.
 * @param {{visits?: number}} [stats] optional counter for benchmarks.
 * @param {string} [fingerprint] precomputed key (used by the memo on a miss).
 * @returns {{rows: Array<Object>, fingerprint: string}}
 */
export function deriveSessionListModel(sessions, stats, fingerprint) {
    const list = Array.isArray(sessions) ? sessions : [];
    const rows = list.map((session) => {
        if (stats) stats.visits = (stats.visits || 0) + 1;
        return {
            id: session && session.id,
            isCurrent: session && session.current === true,
            deviceName: parseUserAgent(session && session.user_agent)
                || (session && session.device)
                || 'Unknown Device',
            ipText: (session && session.ip_address)
                || (session && session.ip)
                || 'Unknown',
            lastActiveText: formatDate(
                (session && session.last_activity) || (session && session.last_used),
            ),
        };
    });
    return {
        rows,
        fingerprint: fingerprint === undefined ? deriveSessionListFingerprint(sessions) : fingerprint,
    };
}

/* ---- bounded memo ------------------------------------------------------- */

/**
 * Return the derived row model, recomputing only when the session list
 * changes. Repeated renders over an unchanged list share one model object;
 * hits refresh LRU recency without changing the cached (immutable) model.
 *
 * @param {unknown} sessions - Raw session entries.
 * @returns {{rows: Array<Object>, fingerprint: string}}
 */
export function getSessionListModel(sessions) {
    const key = deriveSessionListFingerprint(sessions);
    const hit = sessionListModelCache.get(key);
    if (hit) {
        sessionListModelCache.delete(key);
        sessionListModelCache.set(key, hit);
        return hit;
    }
    sessionListModelComputes.count += 1;
    const model = deriveSessionListModel(sessions, undefined, key);
    if (sessionListModelCache.size >= SESSION_LIST_MODEL_CACHE_CAP) {
        const oldest = sessionListModelCache.keys().next().value;
        if (oldest !== undefined) sessionListModelCache.delete(oldest);
    }
    sessionListModelCache.set(key, model);
    return model;
}

/** Drop every cached model (hard account switch / full snapshot replacement). */
export function invalidateSessionListModel() {
    sessionListModelCache.clear();
}

/** Reset the compute counter (perf regression tests). */
export function resetSessionListModelStats() {
    sessionListModelComputes.count = 0;
}

/** Diagnostics snapshot for perf regression tests. */
export function getSessionListModelStats() {
    return {
        computations: sessionListModelComputes.count,
        size: sessionListModelCache.size,
        cap: SESSION_LIST_MODEL_CACHE_CAP,
    };
}
