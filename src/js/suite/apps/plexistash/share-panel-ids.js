/**
 * Stable, per-instance ids for the PlexiStash share panel.
 *
 * openSharePanel() builds a fresh dialog on every call and does not remove a
 * panel that is already mounted, so more than one instance can be in the DOM
 * at once. The combobox inside each panel used fixed ids
 * (`plexistash-share-search` / `-search-error` / `-results`): with two panels
 * mounted the ids were duplicated, and each input's aria-controls resolved to
 * the first panel's listbox. Derive every id from the panel's instance key —
 * the same monotonic counter that already makes its heading id unique — and
 * hand the whole set to the render so markup, validation links and
 * aria-controls stay in sync across re-renders.
 *
 * Pure and dependency-free: strings in, strings out, so a plain-stub node test
 * can assert the contract without a DOM implementation.
 */

/** Sanitize an instance key before embedding it in an id. */
function safeSharePanelKey(instanceKey) {
  const key = String(instanceKey ?? '').replace(/[^A-Za-z0-9_-]/g, '_');
  return key || '0';
}

/** Every id owned by one share-panel instance. */
export function sharePanelIds(instanceKey) {
  const key = safeSharePanelKey(instanceKey);
  return {
    title: `plexistash-share-title-${key}`,
    search: `plexistash-share-${key}-search`,
    error: `plexistash-share-${key}-search-error`,
    results: `plexistash-share-${key}-results`,
  };
}
