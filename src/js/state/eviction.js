import { MESSAGE_CACHE_CAP_PER_CHANNEL, MESSAGE_CACHE_TTL_MS } from "../state-helpers.js";

export async function evictMessagesByIds(appState, ids) {
  if (!appState.db || !ids.length) return;
  await new Promise((resolve, reject) => {
    const tx = appState.db.transaction("messages", "readwrite");
    const store = tx.objectStore("messages");
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("evict tx failed"));
    tx.onabort = () => reject(tx.error || new Error("evict tx aborted"));
    for (const id of ids) {
      store.delete(String(id));
      store.delete(id);
    }
  }).catch(() => {});
}

export async function enforceMessageCap(appState, channelId) {
  if (!appState.db) return;
  const cap = MESSAGE_CACHE_CAP_PER_CHANNEL;
  const count = await new Promise((resolve) => {
    const tx = appState.db.transaction("messages", "readonly");
    const store = tx.objectStore("messages");
    const index = store.index("channel_id");
    const req = index.count(IDBKeyRange.only(String(channelId)));
    req.onsuccess = () => resolve(req.result || 0);
    req.onerror = () => resolve(0);
  });
  if (count <= cap) return;
  const overflow = count - cap;
  await new Promise((resolve, reject) => {
    const tx = appState.db.transaction("messages", "readwrite");
    const store = tx.objectStore("messages");
    const index = store.index("created_at");
    let deleted = 0;
    const cursorReq = index.openCursor(null, "next");
    cursorReq.onsuccess = (e) => {
      const cursor = e.target.result;
      if (!cursor || deleted >= overflow) return;
      const val = cursor.value;
      if (String(val.channel_id) === String(channelId)) {
        cursor.delete();
        deleted++;
      }
      cursor.continue();
    };
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("cap tx failed"));
    tx.onabort = () => reject(tx.error || new Error("cap tx aborted"));
  }).catch(() => {});
}

export async function evictExpiredMessages(appState, channelId) {
  if (!appState.db) return;
  const cutoff = Date.now() - MESSAGE_CACHE_TTL_MS;
  // Only an absent/null channel id means "every channel". A falsy value that
  // was actually supplied (e.g. "" or 0, which can come from stringifying a
  // missing/empty server id) must stay scoped to that channel: using a bare
  // `!channelId` check silently widened TTL deletion to the whole cache.
  const allChannels = channelId === undefined || channelId === null;
  const target = allChannels ? null : String(channelId);
  await new Promise((resolve, reject) => {
    const tx = appState.db.transaction("messages", "readwrite");
    const store = tx.objectStore("messages");
    const index = store.index("created_at");
    const range = IDBKeyRange.upperBound(cutoff);
    const cursorReq = index.openCursor(range, "next");
    cursorReq.onsuccess = (e) => {
      const cursor = e.target.result;
      if (!cursor) return;
      const val = cursor.value;
      if (allChannels || String(val.channel_id) === target) cursor.delete();
      cursor.continue();
    };
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("ttl tx failed"));
    tx.onabort = () => reject(tx.error || new Error("ttl tx aborted"));
  }).catch(() => {});
}
