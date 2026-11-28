/**
 * Joined-members section header count (federated remote members in the member
 * list).
 *
 * addJoinMemberIndicators() creates the "Joined Members — N" section once and
 * thereafter returns early on every roster change, so the painted numeral was
 * frozen at first render and never announced: a retained visual-only status
 * with no role, no accessible name and no live region. One helper derives the
 * normalized count, its accessible name and the live semantics, then rewrites
 * them on every update path (WCAG 4.1.2 / 4.1.3). The painted copy is gated on
 * a real change so repeated roster refreshes do not re-announce an identical
 * count. Pure scalars plus one attribute-sync helper; no DOM deep-diff.
 */

/** Coerce an untrusted remote-member count to a finite, non-negative integer. */
export function normalizeJoinMemberCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Accessible name mirroring the painted Joined-members count. */
export function joinedMembersLabel(value) {
  return normalizeJoinMemberCount(value) + ' joined members';
}

/**
 * Repaint a retained Joined-members badge from one count, keeping its name and
 * live-region semantics in sync.
 * @returns {boolean} false when no badge node was supplied
 */
export function syncJoinedMembersCount(section, value) {
  if (!section) return false;
  const badge = typeof section.querySelector === 'function'
    ? section.querySelector('.Joined-members-count') : null;
  if (!badge) return false;
  const count = normalizeJoinMemberCount(value);
  // The badge is a retained polite status region. Roster refreshes commonly
  // carry an unchanged count, so repainting the same copy would re-announce it.
  const text = String(count);
  if (badge.textContent !== text) badge.textContent = text;
  if (typeof badge.setAttribute === 'function') {
    badge.setAttribute('role', 'status');
    badge.setAttribute('aria-live', 'polite');
    badge.setAttribute('aria-atomic', 'true');
    badge.setAttribute('aria-label', joinedMembersLabel(count));
  }
  return true;
}

export default {
  normalizeJoinMemberCount,
  joinedMembersLabel,
  syncJoinedMembersCount,
};
