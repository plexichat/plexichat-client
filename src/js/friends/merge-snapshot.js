/**
 * Merge a freshly-fetched relationships snapshot over the in-memory list.
 *
 * F3: a gateway RELATIONSHIP_ADD / RELATIONSHIP_REMOVE (or an in-place
 * relationship update) can land while the HTTP snapshot fetch is in
 * flight. Applying the fetched snapshot unconditionally would clobber
 * those newer events, and the stale state would survive until the next
 * reload. This helper replays every entry the WS touched during the
 * fetch window on top of the fetched list so the freshest data wins:
 *
 *  - entries WS added during the window are kept (even if the snapshot
 *    does not contain them),
 *  - entries WS replaced during the window keep the newer WS version,
 *  - entries WS removed during the window stay removed,
 *  - everything else comes from the fetched snapshot.
 *
 * @param {Array<Object>} beforeList - AppState.relationships before the fetch started.
 * @param {Array<Object>} fetchedList - The snapshot returned by the API.
 * @param {Array<Object>} nowList - AppState.relationships at fetch-resolution time.
 * @returns {Array<Object>} Merged relationship list.
 */
export function mergeRelationshipSnapshot(beforeList, fetchedList, nowList) {
    const before = (beforeList || []).map((r) => [String(r.user_id), r]);
    const beforeById = new Map(before);
    const now = Array.isArray(nowList) ? nowList : [];
    const nowKeys = new Set(now.map((r) => String(r.user_id)));

    // Entries the WS added or replaced during the fetch window: present in
    // the current list with no pre-fetch counterpart, or a different object
    // than the pre-fetch snapshot. (In-place presence mutations reuse the
    // same object reference and are deliberately not treated as conflicts —
    // the snapshot's presence is as fresh as the WS event there.)
    const wsTouched = [];
    const seen = new Set();
    for (const rel of now) {
        const key = String(rel.user_id);
        if (seen.has(key)) continue;
        seen.add(key);
        const beforeEntry = beforeById.get(key);
        if (!beforeEntry || rel !== beforeEntry) {
            wsTouched.push(rel);
        }
    }
    const wsTouchedKeys = new Set(wsTouched.map((r) => String(r.user_id)));

    // Entries the WS removed during the fetch window: present before the
    // fetch, absent from the current list.
    const wsRemovedKeys = new Set(
        [...beforeById.keys()].filter((key) => !nowKeys.has(key)),
    );

    const merged = [];
    const mergedKeys = new Set();
    for (const rel of Array.isArray(fetchedList) ? fetchedList : []) {
        const key = String(rel.user_id);
        if (wsTouchedKeys.has(key) || wsRemovedKeys.has(key)) continue;
        if (mergedKeys.has(key)) continue;
        mergedKeys.add(key);
        merged.push(rel);
    }
    // Re-apply WS-touched entries on top (newest wins).
    for (const rel of wsTouched) {
        const key = String(rel.user_id);
        if (mergedKeys.has(key)) continue;
        mergedKeys.add(key);
        merged.push(rel);
    }
    return merged;
}