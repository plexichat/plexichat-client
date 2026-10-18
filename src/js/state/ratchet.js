export const ratchetIntervalCache = {
  _store: new Map(),
  set(channelId, interval) {
    if (!channelId || !interval) return;
    this._store.set(String(channelId), interval);
  },
  get(channelId) {
    if (!channelId) return null;
    return this._store.get(String(channelId)) || null;
  },
  delete(channelId) {
    if (!channelId) return;
    this._store.delete(String(channelId));
  },
  clear() {
    this._store.clear();
  },
};
