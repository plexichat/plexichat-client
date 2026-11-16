/**
 * Pure grouping/summary helpers for PlexiScribe's version-history browser.
 * Kept DOM-free so the history UI can present coherent revisions instead of a
 * flat op stream, and so the grouping is unit-testable in isolation.
 */

const BUCKET_MS = 5 * 60 * 1000;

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
    if (entry && entry.actor_id != null) return String(entry.actor_id);
    if (op.actor_id != null) return String(op.actor_id);
    return 'unknown';
}

/**
 * Group an op log into reviewable versions. A full-document snapshot starts a
 * new version; subsequent edits are bucketed per actor in 5-minute windows.
 * @returns {Array<{id:string,label:string,created_at:number,actor:string,ops:Array,snapshot:?string}>}
 *   Newest first.
 */
export function groupHistoryOps(ops) {
    const versions = [];
    let current = null;
    const sorted = (Array.isArray(ops) ? ops : [])
        .slice()
        .sort((a, b) => timestampOf(a) - timestampOf(b));

    sorted.forEach((entry) => {
        const op = opOf(entry);
        const ts = timestampOf(entry);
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

    return versions.reverse();
}

/** Short human-readable summary of a version for the history list. */
export function summarizeVersion(version) {
    const counts = {};
    (version.ops || []).forEach((entry) => {
        const type = opOf(entry).op_type || 'edit';
        counts[type] = (counts[type] || 0) + 1;
    });
    const parts = Object.keys(counts).sort().map((type) => counts[type] + ' ' + type);
    return parts.length ? parts.join(' · ') : 'No operations';
}

/** Stable key for a version so user labels survive re-grouping. */
export function versionKey(version) {
    return String((version && version.created_at) || 0) + ':' + String((version && version.actor) || 'unknown');
}

/** Resolve a user-defined checkpoint label, falling back to the generated one. */
export function labelOf(version, labels) {
    const custom = labels && labels[versionKey(version)];
    return custom ? String(custom) : String((version && version.label) || 'Edits');
}

/** A bounded, escaped-free snippet of a saved snapshot for preview panes. */
export function snapshotSnippet(version, limit = 240) {
    const raw = String((version && version.snapshot) || '');
    let plain = raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    if (plain.length > limit) plain = plain.slice(0, limit) + '…';
    return plain;
}
