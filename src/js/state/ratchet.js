/**
 * Bound the in-memory ratchet interval cache.
 *
 * Keys are channel/server identifiers coming from server data, so the number
 * of distinct keys is not under the client's control. An unbounded Map grows
 * for the lifetime of the tab when a user joins many channels (or a hostile
 * server streams IDs), which is a client-side memory-exhaustion vector. The
 * cache is LRU: a hit refreshes recency and the oldest key is evicted at the
 * cap. Evicted entries are simply refetched on the next lookup.
 */
export const RATCHET_INTERVAL_CACHE_CAP = 256;

export const ratchetIntervalCache = {
  _store: new Map(),

  get size() {
    return this._store.size;
  },

  set(channelId, interval) {
    if (!channelId || !interval) return;
    const key = String(channelId);
    if (this._store.has(key)) this._store.delete(key);
    this._store.set(key, interval);
    while (this._store.size > RATCHET_INTERVAL_CACHE_CAP) {
      const oldest = this._store.keys().next();
      if (oldest.done) break;
      this._store.delete(oldest.value);
    }
  },

  get(channelId) {
    if (!channelId) return null;
    const key = String(channelId);
    if (!this._store.has(key)) return null;
    const interval = this._store.get(key);
    this._store.delete(key);
    this._store.set(key, interval);
    return interval;
  },

  delete(channelId) {
    if (!channelId) return;
    this._store.delete(String(channelId));
  },

  clear() {
    this._store.clear();
  },
};
