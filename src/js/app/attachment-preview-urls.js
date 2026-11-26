// Bounded, per-File object-URL cache for attachment previews.
//
// renderAttachmentPreviews() used to revoke every object URL and re-mint one
// for every image on each render (add, remove, clear). For a queue of N images
// that is N createObjectURL + N revokeObjectURL calls per render even when the
// queue did not change. A File now keeps a single object URL for as long as it
// stays queued: unchanged images are never re-minted, and a URL is revoked only
// when its File actually leaves the queue or the queue is cleared. Entries are
// keyed by File identity (never by name) so distinct files never share a URL,
// and the cache is hard-bounded to `limit` entries.

export function createAttachmentPreviewUrlCache(limit = 20, urlApi = URL) {
  const byFile = new Map(); // File -> object URL (insertion ordered)

  function evictOverLimit() {
    while (byFile.size > limit) {
      const oldest = byFile.keys().next().value;
      urlApi.revokeObjectURL(byFile.get(oldest));
      byFile.delete(oldest);
    }
  }

  return {
    /** Cached object URL for `file`, minted once on first use. */
    get(file) {
      if (byFile.has(file)) return byFile.get(file);
      const url = urlApi.createObjectURL(file);
      byFile.set(file, url);
      evictOverLimit();
      return url;
    },
    /** Revoke URLs for every File not present in `keepFiles`. */
    prune(keepFiles) {
      const keep = keepFiles instanceof Set ? keepFiles : new Set(keepFiles);
      for (const [file, url] of byFile) {
        if (!keep.has(file)) {
          urlApi.revokeObjectURL(url);
          byFile.delete(file);
        }
      }
    },
    /** Revoke every URL and empty the cache. */
    clear() {
      for (const url of byFile.values()) urlApi.revokeObjectURL(url);
      byFile.clear();
    },
    /** Snapshot of currently-live URLs. */
    urls() {
      return [...byFile.values()];
    },
    get size() {
      return byFile.size;
    },
  };
}
