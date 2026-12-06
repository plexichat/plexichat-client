/**
 * Keyboard navigation for the M365-style suite app picker.
 *
 * The picker is a composite widget: it keeps a single tab stop and arrow keys
 * move between its tiles, recent items and footer links. Keeping the logic
 * here (instead of inline in the shell) lets it be unit-tested without booting
 * the whole suite chrome, and lets the shell rewire it whenever the picker is
 * rebuilt (e.g. after the recent-apps section changes).
 */

import { createRovingFocus, isNavigable } from './roving-tabindex.js';

/** Every focusable control inside the picker, in DOM order. */
export function focusablePickerItems(picker) {
    if (!picker?.querySelectorAll) return [];
    return [...picker.querySelectorAll('button, a, input, [tabindex]')].filter(isNavigable);
}

/**
 * Create a focus controller for a picker element.
 *
 * @param {HTMLElement} picker
 * @returns {{handleKeydown: Function, focusFirst: Function, refresh: Function,
 *   getItems: Function}}
 */
export function createPickerNavigation(picker) {
    const empty = {
        handleKeydown: () => false,
        focusFirst: () => false,
        refresh: () => false,
        getItems: () => [],
    };
    if (!picker) return empty;

    const roving = createRovingFocus(focusablePickerItems(picker), { orientation: 'vertical' });

    /** Re-read the DOM after the picker content has been rebuilt. */
    const refresh = () => {
        roving.setItems(focusablePickerItems(picker));
        return roving.getActiveIndex() >= 0;
    };

    const handleKeydown = (event) => {
        if (!event) return false;
        // Tab must keep its native behaviour so users can leave the dialog.
        if (event.key === 'Tab') return false;
        return roving.handleKeydown(event);
    };

    return {
        handleKeydown,
        focusFirst() {
            const items = focusablePickerItems(picker);
            if (!items.length) return false;
            roving.setItems(items);
            roving.first();
            return true;
        },
        refresh,
        getItems: () => focusablePickerItems(picker),
    };
}
