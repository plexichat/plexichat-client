/**
 * Shared stacking order for PlexiSuite's dismissible overlays.
 *
 * Escape is one global key, but the suite can have several overlays open at
 * once: the command palette over the app picker, the keyboard cheatsheet over
 * the settings menu, an app dialog under the palette. Each surface used to
 * listen for Escape independently, so a single press could dismiss two layers
 * (the palette's own handler plus the picker's document-level handler).
 *
 * Every overlay joins this stack when it opens and leaves it on every close
 * path; only the topmost layer may claim Escape. A claiming handler calls
 * ``preventDefault()``, so a lower document-level listener that runs later in
 * the same dispatch sees the event as handled and stays put. Layers are
 * ordered by opening order, which is the order the user stacked them in.
 *
 * The stack is dependency-free so shell chrome and app workspaces share one
 * instance.
 */

const layers = [];

/**
 * @param {string} name - Debug identity for the overlay.
 * @returns {{
 *   name: string,
 *   open: () => void,
 *   close: () => void,
 *   isOpen: () => boolean,
 *   isTop: () => boolean,
 *   claimEscape: (event: KeyboardEvent) => boolean,
 * }}
 */
export function createOverlayLayer(name) {
    let entry = null;

    const layer = {
        name: String(name || 'overlay'),

        /** Join the stack. Idempotent while already open. */
        open() {
            if (entry) return;
            entry = { name: layer.name };
            layers.push(entry);
        },

        /** Leave the stack from any position. Idempotent when already closed. */
        close() {
            if (!entry) return;
            const index = layers.lastIndexOf(entry);
            if (index !== -1) layers.splice(index, 1);
            entry = null;
        },

        isOpen: () => entry !== null,

        isTop: () => entry !== null && layers[layers.length - 1] === entry,

        /**
         * True when this layer owns an Escape press: it is topmost and no
         * higher handler already consumed the event. Claims the event with
         * ``preventDefault()`` before returning true.
         *
         * @param {KeyboardEvent} event
         * @returns {boolean}
         */
        claimEscape(event) {
            if (!event || event.key !== 'Escape') return false;
            if (event.defaultPrevented) return false;
            if (!layer.isTop()) return false;
            event.preventDefault();
            return true;
        },
    };
    return layer;
}

/** Open overlay names, bottom to top. Diagnostics and tests only. */
export function openOverlayLayers() {
    return layers.map((entry) => entry.name);
}
