/**
 * Screen-reader announcements for the responsive suite-rail disclosure.
 *
 * The rail toggle mirrors its state into aria-expanded/aria-label, but a screen
 * reader whose focus stays on the button is not told what happened. Route every
 * real state change into one persistent polite live region so the user hears
 * "App rail collapsed" / "App rail expanded".
 *
 * The announcer dedupes by state: repeated click handlers, sync() repaints,
 * media-query replays and redundant refresh calls write nothing, so the shared
 * region cannot be flooded. The first observation only establishes the baseline
 * (no announcement on shell startup).
 *
 * Pure helper: the write callback is injected, so this is testable with plain
 * stubs and scalar/attribute assertions (no DOM APIs, no happy-dom).
 */
export const RAIL_COLLAPSE_MESSAGE = Object.freeze({
    collapsed: 'App rail collapsed',
    expanded: 'App rail expanded',
});

/**
 * @param {(message: string) => void} [write] sink, normally announceSuiteStatus
 *   so the rail reuses the shell's single polite live region.
 */
export function createRailCollapseAnnouncer(write = null) {
    let last = null;

    return {
        /** @returns {boolean} true when this call changed the announced state */
        noteState(collapsed) {
            const next = Boolean(collapsed);
            if (last === next) return false;
            const previous = last;
            last = next;
            if (previous === null) return false; // initial sync: baseline only
            if (typeof write === 'function') {
                write(next ? RAIL_COLLAPSE_MESSAGE.collapsed : RAIL_COLLAPSE_MESSAGE.expanded);
            }
            return true;
        },
        reset() {
            last = null;
        },
    };
}
