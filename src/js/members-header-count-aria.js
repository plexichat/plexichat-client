/**
 * Members sidebar header count ("Members — N").
 *
 * The header <h3> lives in app.html and is retained for the whole session;
 * renderMembersList() rewrites only its textContent on every roster change
 * (initial load, presence updates, member add/update/remove, live updates and
 * role edits). A sighted user saw the count change, but assistive tech got no
 * accessible name mirroring it and no live region, so the new count
 * was never announced and a name painted at creation would drift on updates.
 * Keeping the painted text and its name in one helper means every update path
 * announces exactly what it shows (WCAG 4.1.2 / 4.1.3). The heading role is
 * deliberately preserved -- no role override -- so heading navigation still
 * works. Pure scalars plus one attribute-sync helper; no DOM deep-diff.
 *
 * Presence/live repaints often carry an unchanged total. Rewriting the same
 * string into an aria-live polite region makes screen readers re-announce
 * identical text, so the paint is gated by last-announced text: a distinct
 * message clears then sets the region, a repeat is a no-op.
 */

/** Last announced label, keyed by the retained header node (never global). */
const lastAnnouncedLabels = new WeakMap();

/** Coerce an untrusted member count to a finite, non-negative integer. */
export function normalizeMemberCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Accessible name mirroring the painted "Members — N" header text. */
export function membersHeaderLabel(value) {
  return `Members — ${normalizeMemberCount(value)}`;
}

/**
 * Paint the retained header text and keep its name/live semantics in sync.
 * Distinct counts clear then set the live region; repeats write nothing.
 * @returns {boolean} false when no header node was supplied
 */
export function syncMembersHeaderCount(header, value) {
  if (!header) return false;
  const label = membersHeaderLabel(value);
  const previous = lastAnnouncedLabels.get(header);
  if (previous !== label || header.textContent !== label) {
    // Clear first so assistive tech treats the new string as a fresh message.
    header.textContent = '';
    header.textContent = label;
    lastAnnouncedLabels.set(header, label);
  }
  if (typeof header.setAttribute === 'function') {
    const get = typeof header.getAttribute === 'function'
      ? (name) => header.getAttribute(name)
      : () => null;
    if (get('aria-label') !== label) header.setAttribute('aria-label', label);
    if (get('aria-live') !== 'polite') header.setAttribute('aria-live', 'polite');
    if (get('aria-atomic') !== 'true') header.setAttribute('aria-atomic', 'true');
  }
  return true;
}
