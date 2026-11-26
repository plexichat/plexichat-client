/**
 * Ranking for the PlexiScript Quick Open palette: fuzzy relevance plus a
 * bounded recency bonus. DOM-free so the weighting rules are unit-testable.
 */
import { fuzzyScore } from './fuzzy.js';
import { recencyWeight } from './recent-files.js';

/** Maximum score bonus contributed by recency (keeps fuzzy relevance primary). */
export var RECENCY_BONUS = 120;

/**
 * Rank project files for a query.
 * @param {string} query
 * @param {Array} files objects with `id` and `name`
 * @param {Array} recent MRU history from recent-files.js
 * @param {{limit?:number, now?:number, halfLifeMs?:number, recencyBonus?:number}} [options]
 * @returns {Array<{file:Object, fuzzy:number, recency:number, score:number}>}
 */
export function rankQuickOpen(query, files, recent, options) {
  var opts = options || {};
  var limit = Math.max(1, Math.min(Number(opts.limit) || 50, 200));
  var bonus = Number.isFinite(Number(opts.recencyBonus)) ? Number(opts.recencyBonus) : RECENCY_BONUS;
  var ranked = [];
  var list = Array.isArray(files) ? files : [];

  for (var i = 0; i < list.length; i++) {
    var file = list[i];
    var text = file && typeof file === 'object' ? (file.name != null ? file.name : '') : String(file);
    var fuzzy = fuzzyScore(query, text);
    if (fuzzy < 0) continue;
    var recency = recencyWeight(recent, file && file.id, opts.now, opts.halfLifeMs);
    ranked.push({
      file: file,
      fuzzy: fuzzy,
      recency: recency,
      score: fuzzy + bonus * recency,
      order: i,
    });
  }

  ranked.sort(function (a, b) {
    if (b.score !== a.score) return b.score - a.score;
    if (b.fuzzy !== a.fuzzy) return b.fuzzy - a.fuzzy;
    return a.order - b.order;
  });
  const capped = ranked.slice(0, limit);
// Non-enumerable so DOM-free deep-equality tests still see the same array.
Object.defineProperty(capped, 'totalMatches', { value: ranked.length, enumerable: false });
return capped;
}

/** Short label shown on a result row when recency influenced its position. */
export function matchBadge(entry) {
  if (!entry) return '';
  return entry.recency > 0.25 ? 'recent' : '';
}

/** Plain list of files in ranked order (convenience for the UI layer). */
export function rankedFiles(query, files, recent, options) {
  return rankQuickOpen(query, files, recent, options).map(function (e) { return e.file; });
}

export default { RECENCY_BONUS, rankQuickOpen, matchBadge, rankedFiles };
