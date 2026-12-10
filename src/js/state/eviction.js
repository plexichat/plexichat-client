import {
  MESSAGE_CACHE_CAP_PER_CHANNEL,
  MESSAGE_CACHE_TTL_MS,
  normalizeCreatedAt,
} from "../state-helpers.js";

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
  const target = String(channelId);
  // Cheap fast path: most writes leave the channel at or below the cap.
  const count = await new Promise((resolve) => {
    const tx = appState.db.transaction("messages", "readonly");
    const store = tx.objectStore("messages");
    const index = store.index("channel_id");
    const req = index.count(IDBKeyRange.only(target));
    req.onsuccess = () => resolve(req.result || 0);
    req.onerror = () => resolve(0);
  });
  if (count <= cap) return;

  // Collect just this channel's rows through the channel_id index. The old
  // code walked the global created_at index from the beginning of time and
  // skipped every row belonging to another channel, so evicting one message
  // from a busy channel could step over the whole multi-channel cache. This
  // scan is bounded by the channel's own (capped) bucket instead.
  const rows = await new Promise((resolve) => {
    const tx = appState.db.transaction("messages", "readonly");
    const store = tx.objectStore("messages");
    const index = store.index("channel_id");
    const out = [];
    const cursorReq = index.openCursor(IDBKeyRange.only(target));
    cursorReq.onsuccess = (e) => {
      const cursor = e.target.result;
      if (!cursor) {
        resolve(out);
        return;
      }
      out.push({
        key: cursor.primaryKey,
        ts: normalizeCreatedAt(cursor.value && cursor.value.created_at),
      });
      cursor.continue();
    };
    cursorReq.onerror = () => resolve(out);
  });
  if (rows.length <= cap) return;

  // Oldest first; the timestamp is normalized so string-shaped legacy rows
  // order by their real time instead of by IndexedDB's type ordering.
  rows.sort((a, b) => a.ts - b.ts);
  const doomed = rows.slice(0, rows.length - cap);
  await new Promise((resolve, reject) => {
    const tx = appState.db.transaction("messages", "readwrite");
    const store = tx.objectStore("messages");
    for (const row of doomed) store.delete(row.key);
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
