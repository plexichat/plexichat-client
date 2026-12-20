/**
 * PlexiStash upload-queue completion counter ("N of M").
 *
 * `queueCountEl` is a retained span created once by `ensureQueuePanel()` and
 * repainted by `updateQueueCount()` on add / start / cancel / done / failed.
 * It used to be a visual-only status: the bare "1 of 2" number had no role, no
 * accessible name and no live-region semantics of its own, so assistive tech
 * could not tell what the changing number meant even though the surrounding
 * panel is a polite region. One helper derives the painted text, its accessible
 * name and the live semantics from the same normalized counts, so every update
 * path announces exactly what it shows (WCAG 4.1.2 / 4.1.3). Pure scalars plus
 * one attribute-sync helper; no DOM deep-diff.
 */

/** Coerce an untrusted upload count to a finite, non-negative integer. */
export function normalizeUploadCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Accessible name mirroring the painted "N of M" upload counter. */
export function uploadQueueCountLabel(done, total) {
  const d = normalizeUploadCount(done);
  const t = normalizeUploadCount(total);
  return t ? `${d} of ${t} uploads complete` : 'No uploads';
}

/**
 * Repaint the retained upload-count node from one pair of counts, keeping its
 * accessible name and live-region semantics in sync with the visible text.
 *
 * The node is a polite live region, and every queue transition (add, start,
 * cancel, retry, done, failed) calls this helper. Assigning identical text
 * still replaces the region's text node, which makes assistive tech
 * re-announce the same count (WCAG 4.1.3) - so only write when the painted
 * text or one of the live attributes actually changes.
 * @returns {boolean} true when the node was (re)painted, false when it was
 *   absent or already showed these counts
 */
export function syncUploadQueueCount(node, done, total) {
  if (!node) return false;
  const d = normalizeUploadCount(done);
  const t = normalizeUploadCount(total);
  const text = t ? `${d} of ${t}` : '';
  const attrs = {
    'role': 'status',
    'aria-live': 'polite',
    'aria-atomic': 'true',
    'aria-label': uploadQueueCountLabel(d, t),
  };
  const canName = typeof node.setAttribute === 'function';
  const textChanged = node.textContent !== text;
  const attrsChanged = canName && (
    typeof node.getAttribute !== 'function'
    || Object.entries(attrs).some(([name, value]) => node.getAttribute(name) !== value)
  );
  if (!textChanged && !attrsChanged) return false;
  if (textChanged) node.textContent = text;
  if (canName) {
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  }
  return true;
}

export default {
  normalizeUploadCount,
  uploadQueueCountLabel,
  syncUploadQueueCount,
};
