/**
 * Shared PlexiSuite search helpers.
 *
 * Single implementation of the two concerns every suite/chat search surface
 * duplicates: free-text matching over a field list, and keystroke debouncing
 * with request-sequence protection. Used by the launcher home search, the
 * domain app homes (Stash/Sum/Scribe/Script/Board), and the chat-side
 * artifacts pane.
 */

/**
 * Case-insensitive substring filter over the given fields of each item.
 * Non-string field values are stringified; missing fields are skipped.
 *
 * @param {Array<object>} items
 * @param {string} query Raw (untrimmed) query; empty query returns all items.
 * @param {Array<string>|Function} fields Field names to match, or a function
 *   returning the haystack string for an item.
 * @returns {Array<object>}
 */
export function filterByText(items, query, fields) {
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return items;
    const haystackOf = typeof fields === 'function'
        ? fields
        : (item) => fields.map((field) => item?.[field]).join(' ');
    return items.filter((item) => String(haystackOf(item) || '').toLowerCase().includes(needle));
}

/**
 * Human-readable, screen-reader-friendly result count.
 *
 * @param {number} count
 * @returns {string} "No results" / "1 result" / "N results"
 */
export function formatResultCount(count) {
    const value = Math.max(0, Math.trunc(Number(count) || 0));
    if (value === 0) return 'No results';
    return `${value} result${value === 1 ? '' : 's'}`;
}

/**
 * A cancellable debounce "gate" for search inputs: callers await ``wait()``
 * before firing an expensive (server) search, and any newer input cancels the
 * pending wait. One gate per search surface.
 *
 * @returns {{cancel: () => void, wait: (ms?: number) => Promise<void>, pending: () => boolean}}
 */
export function createDebounceGate() {
    let timer = null;
    let notify = null;
    return {
        cancel() {
            if (timer !== null) {
                clearTimeout(timer);
                timer = null;
            }
            if (notify) {
                const resolve = notify;
                notify = null;
                resolve();
            }
        },
        wait(ms = 200) {
            this.cancel();
            return new Promise((resolve) => {
                notify = resolve;
                timer = setTimeout(() => {
                    timer = null;
                    notify = null;
                    resolve();
                }, ms);
            });
        },
        pending() {
            return timer !== null;
        },
    };
}
