/**
 * Artifact editor live-status badge ("Remote edit received" / "Saved locally").
 *
 * The retained "#artifact-editor-modal-live" <span> is a transient status
 * indicator: markLive() paints it on remote saves / incoming remote content,
 * fades it back to empty after 2.5s, and openEditor() resets it on open. It was
 * painted with a bare textContent assignment and had no role, no accessible
 * name and no live region, so a sighted user saw the status flash while
 * assistive tech got nothing. Keeping the painted text and its name/live
 * semantics in one helper means every update path announces exactly what it
 * shows (WCAG 4.1.2 / 4.1.3). Pure scalars plus one attribute-sync helper;
 * no DOM deep-diff.
 */

/** Normalize an untrusted status value to the text actually painted. */
export function editorLiveStatusText(value) {
  return typeof value === 'string' ? value : '';
}

/** Accessible name mirroring the painted status (empty when the badge clears). */
export function editorLiveStatusLabel(value) {
  return editorLiveStatusText(value);
}

/**
 * Paint the retained badge and keep its status name/live semantics in sync.
 * @returns {boolean} false when no badge node was supplied
 */
export function syncEditorLiveStatus(badge, value) {
  if (!badge) return false;
  const text = editorLiveStatusText(value);
  // Gate the live-region text write: consecutive events carrying the same
  // status copy (e.g. repeated remote edits) must not re-announce.
  if (badge.textContent !== text) badge.textContent = text;
  if (typeof badge.setAttribute === 'function') {
    badge.setAttribute('role', 'status');
    badge.setAttribute('aria-live', 'polite');
    badge.setAttribute('aria-atomic', 'true');
    if (text.trim()) badge.setAttribute('aria-label', text);
    else if (typeof badge.removeAttribute === 'function') badge.removeAttribute('aria-label');
  }
  return true;
}
