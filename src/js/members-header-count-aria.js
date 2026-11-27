/**
 * Members sidebar header count ("Members — N").
 *
 * The header <h3> lives in app.html and is retained for the whole session;
 * renderMembersList() rewrites only its textContent on every roster change
 * (initial load, presence updates, member add/update/remove, live updates and
 * role edits). A sighted user saw the count change, but assistive tech got no
 * accessible name mirroring it and no live-region semantics, so the new count
 * was never announced and a name painted at creation would drift on updates.
 * Keeping the painted text and its name in one helper means every update path
 * announces exactly what it shows (WCAG 4.1.2 / 4.1.3). The heading role is
 * deliberately preserved -- no role override -- so heading navigation still
 * works. Pure scalars plus one attribute-sync helper; no DOM deep-diff.
 */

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
 * @returns {boolean} false when no header node was supplied
 */
export function syncMembersHeaderCount(header, value) {
  if (!header) return false;
  const label = membersHeaderLabel(value);
  header.textContent = label;
  if (typeof header.setAttribute === 'function') {
    header.setAttribute('aria-label', label);
    header.setAttribute('aria-live', 'polite');
    header.setAttribute('aria-atomic', 'true');
  }
  return true;
}
