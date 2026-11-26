/**
 * PlexiScript Quick Open palette filter debounce.
 *
 * The Ctrl+P palette used to call render() on every `input` event. render()
 * runs rankQuickOpen() over every project file (fuzzy score + recency per
 * file, then a full sort) and rebuilds up to 50 result rows with per-row
 * listeners. Typing a short filename therefore paid for a full rescan +
 * repaint per character. Coalesce the burst into one callback carrying the
 * last value. Opening the palette and arrow-key navigation stay synchronous -
 * only free-text typing is gated.
 *
 * Scalar-friendly: `pending` is inspectable and `cancel()` drops a queued
 * callback when the palette is closed or destroyed.
 */
export const QUICK_OPEN_FILTER_DEBOUNCE_MS = 150;

/**
 * @param {(value: string) => void} callback
 * @param {number} [delay]
 * @returns {{schedule:(value:string)=>void, cancel:()=>void, pending:boolean}}
 */
export function createQuickOpenDebouncer(callback, delay = QUICK_OPEN_FILTER_DEBOUNCE_MS) {
    let timer = null;
    const wait = Math.max(0, Number(delay) || 0);
    return {
        schedule(value) {
            if (timer !== null) clearTimeout(timer);
            timer = setTimeout(() => {
                timer = null;
                callback(value);
            }, wait);
        },
        cancel() {
            if (timer !== null) {
                clearTimeout(timer);
                timer = null;
            }
        },
        get pending() { return timer !== null; },
    };
}
