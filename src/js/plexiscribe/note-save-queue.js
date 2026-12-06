/**
 * Bounded debounce for PlexiScribe note (footnote/endnote) draft writes.
 *
 * Editing a note body fires an `input` event per keystroke. Each one used to
 * call `persistSnapshot(true)` — a full document serialize plus an artifact
 * update request — so a single long note produced hundreds of writes. This
 * queue coalesces them into one write per quiet window, with a max-wait cap so
 * a continuous stream of keystrokes still persists periodically: a plain
 * debounce that resets on every call can be starved forever.
 *
 * Cross-user / cross-document isolation: the queue records the identity
 * (account id + artifact id) that enqueued a write. A late timer (or an unload
 * flush) never applies a queued write after the account or the open document
 * changed, so user A's note text can never reach user B's session or artifact.
 */

export const NOTE_SAVE_DEBOUNCE_MS = 400;
export const NOTE_SAVE_MAX_WAIT_MS = 2000;

/**
 * @param {Object} options
 * @param {Function} options.write - performs the (full) draft snapshot write
 * @param {Function} [options.ownerOf] - returns `{ owner, artifactId }`
 * @param {Function} [options.schedule] - setTimeout-compatible scheduler
 * @param {Function} [options.cancel] - clearTimeout-compatible canceller
 * @param {Function} [options.now] - clock (ms)
 * @param {number} [options.debounceMs]
 * @param {number} [options.maxWaitMs]
 */
export function createNoteSaveQueue({
  write,
  ownerOf = () => ({ owner: null, artifactId: null }),
  schedule = (fn, ms) => setTimeout(fn, ms),
  cancel = (id) => clearTimeout(id),
  now = () => Date.now(),
  debounceMs = NOTE_SAVE_DEBOUNCE_MS,
  maxWaitMs = NOTE_SAVE_MAX_WAIT_MS,
} = {}) {
  let timer = null;
  let firstQueuedAt = 0;
  let pending = false;
  let pendingOwner = null;
  let pendingArtifactId = null;

  function cancelTimer() {
    if (timer !== null) {
      cancel(timer);
      timer = null;
    }
  }

  function identity() {
    const current = ownerOf() || {};
    return {
      owner: current.owner == null ? null : String(current.owner),
      artifactId: current.artifactId == null ? null : String(current.artifactId),
    };
  }

  function reset() {
    cancelTimer();
    pending = false;
    firstQueuedAt = 0;
    pendingOwner = null;
    pendingArtifactId = null;
  }

  /**
   * Run the pending write now, unless its owner/document changed since it was
   * queued (in which case it is dropped). Returns true only when `write` ran.
   */
  function flush() {
    cancelTimer();
    if (!pending) return false;
    pending = false;
    firstQueuedAt = 0;
    const current = identity();
    const stale =
      current.owner !== pendingOwner || current.artifactId !== pendingArtifactId;
    pendingOwner = null;
    pendingArtifactId = null;
    if (stale) return false;
    write();
    return true;
  }

  /** Queue (or coalesce) a write for the current owner/document. */
  function scheduleWrite() {
    const current = identity();
    if (
      pending &&
      (current.owner !== pendingOwner || current.artifactId !== pendingArtifactId)
    ) {
      // Identity changed while a write was queued: drop the stale one rather
      // than letting it fire under the new account/document.
      flush();
    }
    pendingOwner = current.owner;
    pendingArtifactId = current.artifactId;
    pending = true;
    const at = now();
    if (!firstQueuedAt) firstQueuedAt = at;
    cancelTimer();
    const waited = at - firstQueuedAt;
    timer = schedule(flush, waited >= maxWaitMs ? 0 : debounceMs);
  }

  return {
    scheduleWrite,
    flush,
    cancel: reset,
    get pending() {
      return pending;
    },
  };
}
