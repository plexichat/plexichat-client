/** Pure filtering for PlexiScript run-panel output. */
export var OUTPUT_LEVELS = ['all', 'log', 'warn', 'error', 'cmd'];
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
