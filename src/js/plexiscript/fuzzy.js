/**
 * Pure fuzzy file-search scoring for PlexiScript's Quick Open palette.
 *
 * DOM-free so the ranking rules can be unit tested. A query matches when its
 * characters appear in order in the candidate text (subsequence match); the
 * score rewards prefix/substring hits, word boundaries and adjacent characters
 * so short queries surface the most likely file first.
 */

/**
 * Constant character-class regexes used by fuzzyScore()'s boundary scan.
 *
 * fuzzyScore() runs once per candidate on every Quick Open keystroke (and
 * again from rankQuickOpen), and the boundary loop below used to evaluate
 * three regex literals for every character of every candidate name. Build the
 * three state-free patterns lazily once and share them; a build counter makes
 * the one-build-across-many-scans invariant assertable. None carries the `g`
 * flag, so no exec state can leak between calls.
 */
let _boundaryRegexes = null;
export const fuzzyBoundaryRegexStats = { builds: 0 };

export function getBoundaryRegexes() {
  if (_boundaryRegexes === null) {
    _boundaryRegexes = {
      separator: /[_\-./\\ ]/,
      lower: /[a-z]/,
      upper: /[A-Z]/,
    };
    fuzzyBoundaryRegexStats.builds += 1;
  }
  return _boundaryRegexes;
}

/** Diagnostics/maintenance seam: drop the shared regexes and reset the counter. */
export function clearBoundaryRegexes() {
  _boundaryRegexes = null;
  fuzzyBoundaryRegexStats.builds = 0;
}

/**
 * Score a single candidate against a query.
 * @returns {number} score (>= 0 for a match, -1 for no match).
 */
export function fuzzyScore(query, text) {
    var q = String(query == null ? '' : query).toLowerCase();
    var t = String(text == null ? '' : text).toLowerCase();
    if (!q) return 0;
    if (!t) return -1;

    // Exact prefix and substring are the strongest signals.
    if (t === q) return 1000;
    if (t.startsWith(q)) return 800 - (t.length - q.length);
    var substringAt = t.indexOf(q);
    if (substringAt >= 0) return 500 - substringAt - Math.max(0, t.length - q.length - substringAt) / 10;

    var qi = 0;
    var score = 0;
    var prevMatch = -2;
    var bonusAt = [];
    // Word-boundary positions (start, after separators, and camelCase humps).
    var boundaryRx = getBoundaryRegexes();
    for (var b = 0; b < t.length; b++) {
        if (b === 0 || boundaryRx.separator.test(t[b - 1])) bonusAt.push(b);
        else if (t[b] !== t[b - 1] && boundaryRx.lower.test(t[b - 1]) && boundaryRx.upper.test(String(text)[b])) bonusAt.push(b);
    }
    for (var i = 0; i < t.length && qi < q.length; i++) {
        if (t[i] !== q[qi]) continue;
        var gain = 10;
        if (i === 0) gain += 30;
        if (i === prevMatch + 1) gain += 12;
        if (bonusAt.indexOf(i) !== -1) gain += 18;
        score += gain;
        prevMatch = i;
        qi += 1;
    }
    if (qi < q.length) return -1;
    // Prefer tighter matches when the same letters are spread across a long name.
    return Math.max(0, score - (t.length - q.length));
}

/**
 * Rank candidates by fuzzy score. Stable for equal scores (input order wins).
 *
 * @param {string} query
 * @param {Array} items - objects with a `name` property, or plain strings.
 * @param {number} [limit=50]
 * @returns {Array} the best-matching items in ranked order.
 */
export function fuzzySearch(query, items, limit) {
    var list = Array.isArray(items) ? items : [];
    var max = Math.max(1, Math.min(Number(limit) || 50, 200));
    var ranked = [];
    for (var i = 0; i < list.length; i++) {
        var item = list[i];
        var text = item && typeof item === 'object' ? (item.name != null ? item.name : '') : item;
        var score = fuzzyScore(query, text);
        if (score >= 0) ranked.push({ item: item, score: score, order: i });
    }
    ranked.sort(function (a, b) {
        if (b.score !== a.score) return b.score - a.score;
        return a.order - b.order;
    });
    return ranked.slice(0, max).map(function (r) { return r.item; });
}

export default { fuzzyScore, fuzzySearch };
