/**
 * Bounded, element-local dedup for the settings sessions-list DOM rebuild.
 *
 * Both settings surfaces rebuild `#sessions-list` from scratch on every load:
 * the initial load, revoke-one, revoke-all and account re-entry. The pure row
 * derivation is already memoized (see ../session-list-derive.js), but the
 * `innerHTML = rows.map(...).join('')` assignment still reparsed every row on
 * each of those loads even when the visible list was byte-for-byte identical.
 *
 * The exact key is kept on the container element itself (never in module
 * state), so it cannot leak across users or survive a replaced element. Each
 * branch — error, empty and rows — carries its own key, so a transition
 * between branches always rebuilds instead of reusing a stale markup shape.
 * The row key is a JSON serialization of the derived rows: every field the
 * template reads is present, distinct values cannot concatenate into the same
 * key, and no escaping decision is moved out of the renderer.
 *
 * @module settings/sessions/render-dedup
 */

/** Dataset property used for the render key. */
export const SESSION_RENDER_KEY_ATTR = 'sessionRenderKey';

/**
 * Key for the derived-rows branch. JSON keeps nested values unambiguous; the
 * prefix separates it from the fixed error/empty state keys.
 * @param {Array<Object>} rows derived session rows.
 * @returns {string}
 */
export function sessionRowsRenderKey(rows) {
    return 'rows:' + JSON.stringify(rows);
}

/**
 * Render only when the element's state key changed. `buildHtml` is a callback
 * so escaping and template assembly are skipped entirely on a no-op render,
 * not just the final DOM parse.
 *
 * @param {Element} container - the sessions-list element.
 * @param {string} key - exact key for this branch/state.
 * @param {() => string} buildHtml - builds the markup on a cache miss.
 * @returns {boolean} true when a render actually happened.
 */
export function renderSessionsList(container, key, buildHtml) {
    if (container.dataset[SESSION_RENDER_KEY_ATTR] === key) return false;
    container.innerHTML = buildHtml();
    container.dataset[SESSION_RENDER_KEY_ATTR] = key;
    return true;
}
