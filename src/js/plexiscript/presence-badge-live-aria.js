/**
 * PlexiScript remote-presence badge ("N editing: ...").
 *
 * The retained ".presence-badge" <span> lives in the PlexiScript status bar.
 * renderPresenceBadge() creates it once and rewrites only its textContent as
 * peers join, leave or time out. It carried no role, no accessible name and no
 * live region, so a sighted user saw the editor count change while assistive
 * tech got nothing; a name painted once would also drift on later updates.
 * Keeping the painted text and its name/live semantics in one helper means
 * every update path announces exactly what it shows (WCAG 4.1.2 / 4.1.3).
 * Pure scalars plus one attribute-sync helper; no DOM deep-diff.
 *
 * Remote cursor packets re-render this badge on every peer event while the
 * peer set usually stays the same, so the painted copy is identical on most
 * calls. A bare textContent rewrite re-announces that same copy on every
 * packet; needsPresenceBadgeCopy() gates the write to real copy changes only.
 */

/** Coerce an untrusted peer count to a finite, non-negative integer. */
export function normalizePeerCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * Painted badge text, e.g. "2 editing: Ada, Bob". Names beyond the first three
 * collapse to an ellipsis so a presence flood cannot grow the live region.
 */
export function presenceBadgeLabel(count, names) {
  const n = normalizePeerCount(count);
  const list = Array.isArray(names)
    ? names.map((name) => String(name == null ? '' : name)).filter(Boolean)
    : [];
  return n + ' editing: ' + list.slice(0, 3).join(', ') + (list.length > 3 ? '…' : '');
}

/**
 * Identical-copy suppression gate: a retained polite region is only written
 * when its announced text actually changes. Unchanged presence packets are a
 * no-op, so a burst of cursor frames cannot flood assistive tech.
 */
export function needsPresenceBadgeCopy(badge, label) {
  if (!badge) return false;
  return badge.textContent !== label;
}

/**
 * Paint the retained badge and keep its status name/live semantics in sync.
 * @returns {boolean} false when no badge node was supplied
 */
export function syncPresenceBadge(badge, count, names) {
  if (!badge) return false;
  const label = presenceBadgeLabel(count, names);
  if (needsPresenceBadgeCopy(badge, label)) badge.textContent = label;
  if (typeof badge.setAttribute === 'function') {
    badge.setAttribute('role', 'status');
    badge.setAttribute('aria-live', 'polite');
    badge.setAttribute('aria-atomic', 'true');
    badge.setAttribute('aria-label', label);
  }
  return true;
}

export default { normalizePeerCount, presenceBadgeLabel, needsPresenceBadgeCopy, syncPresenceBadge };
