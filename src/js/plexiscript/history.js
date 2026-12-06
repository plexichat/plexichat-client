/** Pure command-history helpers for the PlexiScript REPL. */
export var DEFAULT_HISTORY_LIMIT = 100;
export function pushHistory(history, entry, limit) {
    var list = Array.isArray(history) ? history.slice() : [];
    var text = String(entry == null ? '' : entry).trim();
    if (!text) return list;
    if (list.length && list[list.length - 1] === text) return list;
    var max = Math.max(1, Math.min(Number(limit) || DEFAULT_HISTORY_LIMIT, 500));
    list.push(text);
    return list.slice(-max);
}
export function navigateHistory(history, cursor, direction) {
    var list = Array.isArray(history) ? history : [];
    if (!list.length) return { value: '', index: 0 };
    var current = Number(cursor);
    if (!Number.isFinite(current)) current = list.length;
    current = Math.max(0, Math.min(list.length, current));
    if (direction === 'up') {
        var up = Math.max(0, current - 1);
        return { value: list[up], index: up };
    }
    var down = Math.min(list.length, current + 1);
    return { value: down >= list.length ? '' : list[down], index: down };
}
export default { DEFAULT_HISTORY_LIMIT, pushHistory, navigateHistory };
