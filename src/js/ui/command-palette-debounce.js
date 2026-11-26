/**
 * UI command palette query-filter debounce.
 *
 * The command palette used to call setQuery() -> filter() + render() on every
 * `input` event. filter() runs fuzzyMatch() over every registered command
 * (building a fresh haystack string for each command), sorts the scored list
 * and caps it; render() then rebuilds the whole result DOM with per-option
 * listeners. Typing a short query therefore paid for a full scan + sort +
 * repaint per character. Coalesce the burst into one callback carrying the
 * last value. Opening the palette (setQuery('')) and arrow-key navigation stay
 * synchronous - only free-text typing is gated.
 *
 * Scalar-friendly: `pending` is inspectable and `cancel()` drops a queued
 * callback when the palette is closed or destroyed.
 */
export const COMMAND_PALETTE_FILTER_DEBOUNCE_MS = 150;

/**
 * @param {(value: string) => void} callback
 * @param {number} [delay]
 * @returns {{schedule:(value:string)=>void, cancel:()=>void, pending:boolean}}
 */
export function createCommandPaletteDebouncer(callback, delay = COMMAND_PALETTE_FILTER_DEBOUNCE_MS) {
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
