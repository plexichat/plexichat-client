/**
 * Keep an anchored popup menu inside the viewport.
 *
 * Right-anchoring alone can push the left edge off-screen on narrow
 * viewports, and anchoring below the trigger with no top clamp leaves the
 * last items past the fold on short ones. Clamping an offset cannot shrink
 * the box, so the caller's CSS must cap the used width/height first; the
 * floored clamp then keeps that capped box inside the same inset pair the
 * rest of the popup system uses.
 *
 * @param {HTMLElement} menu mounted menu element (position: fixed)
 * @param {HTMLElement} anchor the trigger the menu is anchored to
 * @param {number} [gutter] viewport inset in px
 */
export function placeMenuInViewport(menu, anchor, gutter = 8) {
    const rect = anchor.getBoundingClientRect();
    const top = Math.min(rect.bottom + 6, window.innerHeight - menu.offsetHeight - gutter);
    menu.style.top = Math.max(gutter, top) + "px";
    menu.style.right = Math.max(gutter, window.innerWidth - rect.right) + "px";
}
