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
export function matchesOutputFilter(entry, filter) {
    var f = filter || {};
    var level = String(f.level || 'all').toLowerCase();
    var item = entry || {};
    if (level !== 'all' && normalizeLevel(item.kind) !== level) return false;
    var query = String(f.query == null ? '' : f.query).trim().toLowerCase();
    if (!query) return true;
    return String(item.text == null ? '' : item.text).toLowerCase().indexOf(query) !== -1;
}
export function filterOutput(entries, filter) {
    return (Array.isArray(entries) ? entries : []).filter(function (entry) { return matchesOutputFilter(entry, filter); });
}
export default { OUTPUT_LEVELS, normalizeLevel, matchesOutputFilter, filterOutput };
