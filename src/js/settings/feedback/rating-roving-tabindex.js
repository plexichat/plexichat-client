/**
 * Roving tabindex for the feedback star rating.
 *
 * The rating widget is a single Tab stop: exactly one star carries tabindex 0
 * and the rest carry -1. The active star is the one matching the chosen rating
 * (clamped into range); with no rating yet the first star owns the stop. Kept
 * dependency-free and DOM-light so the behaviour is testable with plain stubs
 * using scalar/attribute assertions only (no happy-dom DOM deep-diff).
 */

/**
 * Resolve the 0-based index of the star that owns the sole tab stop.
 * `activeRating` is the 1-based chosen rating; 0 / invalid means "unrated",
 * which parks the stop on the first star.
 */
export function ratingTabStop(count, activeRating) {
    const total = Number(count);
    if (!Number.isFinite(total) || total <= 0) return -1;
    const rating = Number(activeRating);
    if (!Number.isFinite(rating) || rating <= 0) return 0;
    const clamped = Math.min(Math.max(Math.floor(rating), 1), total);
    return clamped - 1;
}

/**
 * Apply the single tab stop across `stars` from the active rating.
 * Returns the 0-based index that received the stop, or -1 when empty.
 */
export function applyRatingRovingTabindex(stars, activeRating) {
    const list = Array.from(stars || []);
    const target = ratingTabStop(list.length, activeRating);
    list.forEach((star, index) => {
        if (star && typeof star === 'object') {
            star.tabIndex = index === target ? 0 : -1;
        }
    });
    return target;
}
