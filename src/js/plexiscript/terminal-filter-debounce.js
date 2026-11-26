/**
 * PlexiScript terminal query-filter debounce.
 *
 * The terminal query field used to call setTerminalFilter() on every `input`
 * event. That calls rerenderTerminal(), which runs filterOutput() over every
 * buffered line (up to MAX_OUTPUT_ENTRIES) and rebuilds the whole output DOM.
 * Typing a short query therefore paid for a full scan + repaint per character.
 * Coalesce the burst into one callback carrying the last value. Select/level
 * changes and line appends stay synchronous - only free-text typing is gated.
 *
 * Scalar-friendly: `pending` is inspectable and `cancel()` drops a queued
 * callback when the panel is torn down.
 */
export const TERMINAL_FILTER_DEBOUNCE_MS = 150;

/**
 * @param {(value: string) => void} callback
 * @param {number} [delay]
 * @returns {{schedule:(value:string)=>void, cancel:()=>void, pending:boolean}}
 */
export function createTerminalFilterDebouncer(callback, delay = TERMINAL_FILTER_DEBOUNCE_MS) {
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
