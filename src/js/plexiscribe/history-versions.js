/**
 * Pure grouping/summary helpers for PlexiScribe's version-history browser.
 * Kept DOM-free so the history UI can present coherent revisions instead of a
 * flat op stream, and so the grouping is unit-testable in isolation.
 */

const BUCKET_MS = 5 * 60 * 1000;

// Bounds for history data supplied by getArtifactOps(). The op log is
// attacker-influenced (a hostile peer or a compromised API response): an
// unbounded log used to produce an unbounded number of version objects, an
// unbounded per-version `counts` map (one key per distinct op_type string),
// and ultimately one DOM row per version in the history panel. Cap all of
// these so grouping and painting stay constant-bounded.
export const MAX_HISTORY_OPS = 2000;
export const MAX_HISTORY_VERSIONS = 250;
export const MAX_OP_TYPE_LENGTH = 64;
export const MAX_OP_TYPES = 24;
export const MAX_SUMMARY_LENGTH = 300;
export const MAX_LABEL_LENGTH = 120;
export const MAX_HISTORY_LABELS = 500;

function opOf(entry) {
    return (entry && entry.op) || entry || {};
}

function timestampOf(entry) {
    const op = opOf(entry);
    const raw = (entry && entry.created_at) != null ? entry.created_at : op.created_at;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : 0;
}

function actorOf(entry) {
    const op = opOf(entry);
    if (entry && entry.actor_id != null) return String(entry.actor_id).slice(0, 128);
    if (op.actor_id != null) return String(op.actor_id).slice(0, 128);
    return 'unknown';
}

/**
 * Group an op log into reviewable versions. A full-document snapshot starts a
 * new version; subsequent edits are bucketed per actor in 5-minute windows.
 *
 * The sort key is computed once per entry (decorate-sort-undecorate). The old
 * comparator called `timestampOf()` (an O(1) normalizer that unwraps `entry.op`
 * and coerces `created_at`) O(n log n) times, and the grouping loop called it a
 * second time for every kept entry. The decorated array here is a temporary,
 * per-call structure: `.map()` builds a new array so the caller's op log is
 * never reordered in place, and nothing is cached between calls or users. The
 * pinned `ts` is reused for bucketing and for `version.created_at`, so the
 * output is byte-for-byte identical to recomputing it in the loop.
 *
 * @param {Array} ops
 * @param {(entry:*) => number} [normalize] Injectable for instrumentation;
 *   defaults to the real `timestampOf`.
 * @returns {Array<{id:string,label:string,created_at:number,actor:string,ops:Array,snapshot:?string}>}
 *   Newest first.
 */
export function groupHistoryOps(ops, normalize = timestampOf) {
    const versions = [];
    let current = null;
    // Decorate: one normalization per op, bounded by the caller's op log.
    // Sort then keep only the most recent ops. Slicing by count (instead of
    // breaking out of the grouping loop) keeps the newest revisions, which is
    // what the reversed, newest-first result is meant to show.
    const decorated = (Array.isArray(ops) ? ops : []).map((entry) => ({
        entry,
        ts: normalize(entry),
    }));
    decorated.sort((a, b) => a.ts - b.ts);
    const sorted = decorated.slice(-MAX_HISTORY_OPS);

    sorted.forEach(({ entry, ts }) => {
        const op = opOf(entry);
        const actor = actorOf(entry);
        const bucket = Math.floor(ts / BUCKET_MS);
        const snapshot = op.op_type === 'replace_all' && typeof op.fullContent === 'string'
            ? op.fullContent
            : null;
        if (snapshot || !current || current.actor !== actor || current.bucket !== bucket) {
            current = {
                id: 'version-' + (versions.length + 1),
                label: snapshot ? 'Saved revision' : 'Edits',
                created_at: ts,
                actor,
                bucket,
                ops: [],
                snapshot,
            };
            versions.push(current);
        }
        current.ops.push(entry);
        if (snapshot) current = null;
    });

    // Keep only the newest versions before handing them to the DOM renderer.
    return versions.reverse().slice(0, MAX_HISTORY_VERSIONS);
}

/** Short human-readable summary of a version for the history list. */
export function summarizeVersion(version) {
    // Null prototype: op_type is attacker-controlled, so a plain `{}` would
    // let keys like "__proto__"/"constructor" hit inherited properties.
    const counts = Object.create(null);
    (version.ops || []).forEach((entry) => {
        const type = String(opOf(entry).op_type || 'edit').slice(0, MAX_OP_TYPE_LENGTH);
        // Once the distinct-type budget is spent, keep counting only types we
        // already track; never grow the map without bound.
        if (!Object.prototype.hasOwnProperty.call(counts, type) &&
            Object.keys(counts).length >= MAX_OP_TYPES) return;
        counts[type] = (counts[type] || 0) + 1;
    });
    const parts = Object.keys(counts).sort().map((type) => counts[type] + ' ' + type);
    const summary = parts.length ? parts.join(' · ') : 'No operations';
    return summary.length > MAX_SUMMARY_LENGTH
        ? summary.slice(0, MAX_SUMMARY_LENGTH) + '…'
        : summary;
}

/** Stable key for a version so user labels survive re-grouping. */
export function versionKey(version) {
    return String((version && version.created_at) || 0) + ':' + String((version && version.actor) || 'unknown');
}

/** Resolve a user-defined checkpoint label, falling back to the generated one. */
export function labelOf(version, labels) {
    const key = versionKey(version);
    // Only honour an own property: an inherited Object.prototype key must
    // never be treated as a stored checkpoint name. Clamp the length so a
    // poisoned label cannot produce an unbounded text/DOM node.
    const custom = labels && Object.prototype.hasOwnProperty.call(labels, key)
        ? labels[key]
        : null;
    if (custom) return String(custom).slice(0, MAX_LABEL_LENGTH);
    return String((version && version.label) || 'Edits').slice(0, MAX_LABEL_LENGTH);
}

/** A bounded, escaped-free snippet of a saved snapshot for preview panes. */
export function snapshotSnippet(version, limit = 240) {
    const raw = String((version && version.snapshot) || '');
    let plain = raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    if (plain.length > limit) plain = plain.slice(0, limit) + '…';
    return plain;
}
