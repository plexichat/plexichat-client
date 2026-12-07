/**
 * PlexiStash one-click restore button accessible-name sync.
 *
 * createQuickRestoreButton() reuses ONE button across four visible states:
 * "Quick restore" -> "Restoring…" -> "Restored" (or "Retry restore" on error).
 * The button used to paint its aria-label only in the creation markup, so
 * assistive tech kept announcing "Restore version N immediately" while the
 * visible text described the current state -- the old name went stale on every
 * update path. Deriving the painted text and its accessible name from the same
 * normalized state/version means every path announces exactly what it shows
 * (WCAG 4.1.2 / 4.1.3). Pure scalars plus one attribute-sync helper; no DOM
 * deep-diff.
 */

/** Coerce an untrusted version id to the string used in the accessible name. */
export function normalizeVersionId(version) {
  const id = version && version.id;
  return id === null || id === undefined || id === '' ? '' : String(id);
}

/** Visible glyphs for a quick-restore state. */
export function quickRestoreText(state, label) {
  if (state === 'busy') return 'Restoring…';
  if (state === 'success') return 'Restored';
  if (state === 'error') return 'Retry restore';
  return label || 'Quick restore';
}

/** Accessible name mirroring the painted text, with version context retained. */
export function quickRestoreAccessibleName(state, version, label) {
  const id = normalizeVersionId(version);
  const suffix = id ? ' version ' + id : '';
  if (state === 'busy') return 'Restoring' + suffix + '…';
  if (state === 'success') return id ? 'Version ' + id + ' restored' : 'Restored';
  if (state === 'error') return 'Retry restoring' + suffix;
  return 'Restore' + suffix + ' immediately';
}

/**
 * Paint the retained button's text and accessible name from one state, so the
 * name can never drift from what is visible.
 * @returns {boolean} false when no button node was supplied
 */
export function syncQuickRestoreButton(button, version, state, label) {
  if (!button) return false;
  button.textContent = quickRestoreText(state, label);
  if (typeof button.setAttribute === 'function') {
    button.setAttribute('aria-label', quickRestoreAccessibleName(state, version, label));
  }
  return true;
}

export default {
  normalizeVersionId,
  quickRestoreText,
  quickRestoreAccessibleName,
  syncQuickRestoreButton,
};
