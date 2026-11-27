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
 * @returns {boolean} false when no node was supplied
 */
export function syncUploadQueueCount(node, done, total) {
  if (!node) return false;
  const d = normalizeUploadCount(done);
  const t = normalizeUploadCount(total);
  node.textContent = t ? `${d} of ${t}` : '';
  if (typeof node.setAttribute === 'function') {
    node.setAttribute('role', 'status');
    node.setAttribute('aria-live', 'polite');
    node.setAttribute('aria-atomic', 'true');
    node.setAttribute('aria-label', uploadQueueCountLabel(d, t));
  }
  return true;
}

export default {
  normalizeUploadCount,
  uploadQueueCountLabel,
  syncUploadQueueCount,
};
