/** Pure filtering for PlexiScript run-panel output. */
export var OUTPUT_LEVELS = ['all', 'log', 'warn', 'error', 'cmd'];

/**
 * Maximum number of terminal entries retained in memory. Sandboxed programs
 * (and the debugger) stream output line by line; without a cap the buffer grew
 * without bound and every append rebuilt the entire DOM list, so a program
 * that logged in a loop could exhaust memory and freeze the main thread.
 */
export var MAX_OUTPUT_ENTRIES = 300;

/**
 * Append one entry to a bounded output buffer, returning a new array that
 * keeps at most `limit` of the most recent entries. Non-array input and
 * non-string text/kind are normalized so corrupt persisted state cannot
 * smuggle unexpected value types into the buffer.
 */
export function appendOutputEntry(entries, text, kind, limit) {
    var list = Array.isArray(entries) ? entries.slice() : [];
    list.push({ text: String(text == null ? '' : text), kind: kind || 'log' });
    var max = Math.max(1, Math.min(Number(limit) || MAX_OUTPUT_ENTRIES, 5000));
    if (list.length > max) list = list.slice(-max);
    return list;
}

export function normalizeLevel(kind) {
    var k = String(kind == null ? '' : kind).toLowerCase();
    if (k === 'stderr' || k === 'error') return 'error';
    if (k === 'warn' || k === 'warning') return 'warn';
    if (k === 'cmd' || k === 'command') return 'cmd';
    if (k === 'log' || k === 'info' || k === 'debug') return 'log';
    return k || 'log';
}
/**
 * Normalize a filter object once into its primitive match keys. This derives
 * only immutable strings from the filter (`level` lowercased, `query` trimmed
 * and lowercased) and never touches an entry, so the result can be reused for
 * the duration of a single filter pass without any stale-lifetime risk. The
 * previous code recomputed these on every one of up to MAX_OUTPUT_ENTRIES
 * rows on every filter keystroke.
 */
function prepareFilter(filter) {
    var f = filter || {};
    return {
        level: String(f.level || 'all').toLowerCase(),
        query: String(f.query == null ? '' : f.query).trim().toLowerCase(),
    };
}

/** Core row match against already-normalized filter keys. */
function matchesPrepared(item, level, query) {
    if (level !== 'all' && normalizeLevel(item.kind) !== level) return false;
    if (!query) return true;
    return String(item.text == null ? '' : item.text).toLowerCase().indexOf(query) !== -1;
}

export function matchesOutputFilter(entry, filter) {
    var prepared = prepareFilter(filter);
    return matchesPrepared(entry || {}, prepared.level, prepared.query);
}
export function filterOutput(entries, filter) {
    var prepared = prepareFilter(filter);
    var level = prepared.level;
    var query = prepared.query;
    return (Array.isArray(entries) ? entries : []).filter(function (entry) {
        return matchesPrepared(entry || {}, level, query);
    });
}
export default { OUTPUT_LEVELS, normalizeLevel, matchesOutputFilter, filterOutput };
