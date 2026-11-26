/**
 * Pure most-recently-used tracking for the PlexiScript Quick Open palette.
 *
 * History entries are `{ id, ts }` objects. Recency is converted into a small
 * 0..1 weight that can be added to a fuzzy score so recently opened files float
 * to the top when a query matches several candidates equally well.
 */

export var DEFAULT_RECENT_LIMIT = 30;
export var DEFAULT_HALF_LIFE_MS = 10 * 60 * 1000; // 10 minutes
export var DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 1 day

function finite(value, fallback) {
  var n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** Record that `id` was opened, moving it to the front and bounding the list. */
export function touchRecent(history, id, now) {
  var key = String(id == null ? '' : id);
  if (!key) return (Array.isArray(history) ? history : []).slice();
  var ts = finite(now, Date.now());
  var out = (Array.isArray(history) ? history : [])
    .filter(function (e) { return e && String(e.id) !== key; });
  out.unshift({ id: key, ts: ts });
  return out.slice(0, DEFAULT_RECENT_LIMIT);
}

/** 0-based position of `id` in the MRU list, or -1 when absent. */
export function recencyRank(history, id) {
  var key = String(id == null ? '' : id);
  return (Array.isArray(history) ? history : []).findIndex(function (e) {
    return e && String(e.id) === key;
  });
}

/**
 * Recency weight in 0..1 combining how recently the file was opened with how
 * far up the MRU list it sits. Older and lower-ranked entries decay toward 0.
 */
export function recencyWeight(history, id, now, halfLifeMs) {
  var rank = recencyRank(history, id);
  if (rank === -1) return 0;
  var entry = history[rank];
  var age = Math.max(0, finite(now, Date.now()) - finite(entry.ts, 0));
  var half = Math.max(1, finite(halfLifeMs, DEFAULT_HALF_LIFE_MS));
  var timeFactor = Math.pow(0.5, age / half);
  var rankFactor = 1 / (1 + rank);
  return Math.max(0, Math.min(1, timeFactor * rankFactor));
}

/** Drop entries older than `maxAgeMs`. */
export function pruneRecent(history, now, maxAgeMs) {
  var cutoff = finite(now, Date.now()) - Math.max(0, finite(maxAgeMs, DEFAULT_MAX_AGE_MS));
  return (Array.isArray(history) ? history : []).filter(function (e) {
    return e && finite(e.ts, 0) >= cutoff;
  });
}

/** Ids of the MRU list, most recent first. */
export function recentIds(history) {
  return (Array.isArray(history) ? history : []).map(function (e) { return e && e.id; });
}

export default {
  DEFAULT_RECENT_LIMIT,
  DEFAULT_HALF_LIFE_MS,
  DEFAULT_MAX_AGE_MS,
  touchRecent,
  recencyRank,
  recencyWeight,
  pruneRecent,
  recentIds,
};
