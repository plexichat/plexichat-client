/**
 * One-shot `channelId -> row element` index for the unread-badge refresh.
 *
 * `updateUnreadUI()` used to issue one `document.querySelector` with an
 * interpolated `.channel-item[data-channel-id="..."]` selector for *every*
 * entry of `AppState.unreadCounts`, on every unread event (i.e. every incoming
 * message). With a few hundred unread channels that is a few hundred full
 * CSS-selector scans of the whole document per message, even though the badge
 * update only touches rows that are already rendered in the sidebar.
 *
 * This helper does the equivalent work with a single `querySelectorAll` plus
 * O(1) Map lookups. The index is built fresh on each call and is never retained
 * between calls: it is bounded by the number of currently rendered rows and
 * cannot hold a stale element from a previous render or a different account.
 *
 * Querying by attribute *presence* and keying by the attribute's raw value also
 * removes the need to escape a server-controlled channel id into a CSS selector
 * — arbitrary ids are plain Map keys here.
 */

/**
 * Build an index of the rendered channel rows currently in `doc`.
 *
 * @param {Document|object} doc document-like object exposing querySelectorAll
 * @returns {Map<string, Element>} first row in document order per channel id
 */
export function buildChannelItemIndex(doc) {
  const index = new Map();
  const items = doc.querySelectorAll('.channel-item[data-channel-id]');
  for (let i = 0; i < items.length; i += 1) {
    const el = items[i];
    const id = el.getAttribute('data-channel-id');
    if (id === null || index.has(id)) continue; // match querySelector's first-result semantics
    index.set(id, el);
  }
  return index;
}
