/**
 * State cache helpers — extracted from state.js to keep it under 1000 lines.
 * No window globals here; state.js injects AppState where needed.
 */
export const DB_NAME_BASE = "PlexichatCache";
export const DB_VERSION = 3;
export const DB_OPEN_TIMEOUT_MS = 1500;
export const ENCRYPT_CONCURRENCY = 32;
export const MESSAGE_CACHE_CAP_PER_CHANNEL = 500;
export const MESSAGE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const RELATIONSHIP_STORE = "relationships";
export const URL_PREVIEW_CACHE_KEY = "plexichat_url_previews";

export function getNamespacedDBName(appState) {
  const id = appState?.currentUser?.id;
  return id ? `${DB_NAME_BASE}:${String(id)}` : DB_NAME_BASE;
}

export function getRelationshipStorageKey(appState) {
  const id = appState?.currentUser?.id;
  return id ? `plexichat_relationships:${String(id)}` : "plexichat_relationships";
}

export function normalizeCreatedAt(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Date.parse(v);
    if (Number.isFinite(n)) return n;
    const f = Number(v);
    if (Number.isFinite(f)) return f;
  }
  return Date.now();
}

/**
 * Sort records by normalized `created_at`, normalizing each value exactly once.
 *
 * The cache here is a per-call decorated array: one `{ row, ts }` pair per
 * input row, discarded as soon as the sorted result is built. It is therefore
 * bounded by the caller's own (already capped) batch size, never shared between
 * calls or users, and cannot go stale when a new batch arrives.
 *
 * The previous `sort((a, b) => normalizeCreatedAt(a.created_at) -
 * normalizeCreatedAt(b.created_at))` recomputed the normalization O(n log n)
 * times — thousands of `Date.parse` calls per message-cache load. It also made
 * the `Date.now()` fallback for malformed timestamps non-deterministic (a
 * fresh value on every comparison), so equal-invalid rows could order
 * arbitrarily. Decorating fixes both: the fallback is pinned per row.
 *
 * @template T
 * @param {Array<T>} rows
 * @param {(value: *) => number} [normalize] Injectable for instrumentation.
 * @returns {Array<T>} A new array in ascending timestamp order; inputs are not mutated.
 */
export function sortByNormalizedCreatedAt(rows, normalize = normalizeCreatedAt) {
  const decorated = (Array.isArray(rows) ? rows : []).map((row) => ({
    row,
    ts: normalize(row?.created_at),
  }));
  decorated.sort((a, b) => a.ts - b.ts);
  return decorated.map((entry) => entry.row);
}

export function normalizeMessageRecord(msg) {
  if (!msg || typeof msg !== "object") return msg;
  const out = { ...msg };
  if (out.id != null) out.id = String(out.id);
  if (out.channel_id != null) out.channel_id = String(out.channel_id);
  if (out.created_at != null) out.created_at = normalizeCreatedAt(out.created_at);
  if (out.edited_at === undefined) out.edited_at = null;
  if (out.edited === undefined) out.edited = false;
  return out;
}

export function awaitTx(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
  });
}
