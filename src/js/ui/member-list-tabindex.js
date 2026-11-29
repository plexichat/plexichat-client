/**
 * Single tab stop for the re-rendered member roster (UX-145).
 *
 * createMemberItem() used to assign tabIndex = 0 to every row, while the
 * windowed BoundedList only re-derives tab stops for role="option" rows. A
 * re-render, window swap or selection change therefore left one Tab stop per
 * mounted member (or a stale stop). Deriving the attribute from an explicit
 * active flag on both the render and selection paths keeps exactly one.
 *
 * Writes the `tabIndex` property only, so plain object stubs work and the
 * behaviour is assertable with scalar/attribute checks alone.
 */

/** tabIndex for one member row from its active flag. */
export function memberItemTabIndex(isActive) {
    return isActive === true ? 0 : -1;
}

/**
 * Write tabIndex on every row from the active index. A stale/out-of-range
 * index clamps to the first row so a re-render can never leave zero stops.
 *
 * @param {Array<{tabIndex?: number}>} rows plain stubs or DOM rows
 * @param {number} activeIndex index in the supplied array
 * @returns {number} index that received 0, or -1 for an empty list
 */
export function setMemberListTabStops(rows, activeIndex = 0) {
    const list = Array.isArray(rows) ? rows : [];
    if (list.length === 0) return -1;
    let target = Number(activeIndex);
    if (!Number.isFinite(target)) target = 0;
    target = Math.max(0, Math.min(Math.trunc(target), list.length - 1));
    list.forEach((row, index) => {
        if (row && typeof row === 'object') {
            row.tabIndex = memberItemTabIndex(index === target);
        }
    });
    return target;
}

/**
 * Index of the member row that should own the list's sole tab stop.
 *
 * `activeMemberId` is retained across roster re-renders so a focus/selection
 * survives presence updates, but it is not scoped to a server: after a
 * server/account switch (or when the active member leaves) the id is absent
 * from the new rows. The old `findIndex` then returned -1, every mounted row
 * got tabIndex -1, and the roster had no keyboard entry point at all. A stale
 * or absent id now falls back to the first member row, the same default as a
 * null id.
 *
 * @param {Array<{type?: string, member?: object}>} rows full ordered row model
 * @param {string|null} [activeId] retained active member id
 * @param {(member: object) => string} [idOf] optional id extractor
 * @returns {number} index of the active member row, or -1 with no member rows
 */
export function resolveMemberActiveRowIndex(rows, activeId = null, idOf = null) {
  const list = Array.isArray(rows) ? rows : [];
  const firstMember = list.findIndex((row) => row && row.type === 'member');
  if (activeId == null) return firstMember;
  const getId = typeof idOf === 'function'
    ? idOf
    : (member) => String(member?.user_id ?? member?.id ?? '');
  const match = list.findIndex((row) => row && row.type === 'member'
    && getId(row.member) === String(activeId));
  return match >= 0 ? match : firstMember;
}
