import { DB_NAME_BASE, URL_PREVIEW_CACHE_KEY, RELATIONSHIP_STORE } from "../state-helpers.js";
import { clearPlexisumLocalData } from "../suite/shared/plexisum-local-data.js";
import { ratchetIntervalCache } from "./ratchet.js";

function getNamespaced(appState) {
  const id = appState?.currentUser?.id;
  return id ? `${DB_NAME_BASE}:${String(id)}` : DB_NAME_BASE;
}

export async function clearCacheImpl(appState, DB_NAME) {
  console.log("[clearCache] Starting comprehensive cache clear...");
  const getNamespacedDBName = () => getNamespaced(appState);
  const dbNameToDelete = appState._dbName || getNamespacedDBName();
  if (appState.db) {
    try { appState.db.close(); } catch (e) { console.warn("Error closing database:", e); }
    appState.db = null;
    appState._dbName = null;
  }
  const dbsToDelete = new Set([dbNameToDelete, DB_NAME_BASE, DB_NAME]);
  if (appState.currentUser?.id) dbsToDelete.add(`${DB_NAME_BASE}:${String(appState.currentUser.id)}`);
  for (const name of dbsToDelete) {
    try {
      await new Promise((resolve) => {
        const req = indexedDB.deleteDatabase(name);
        req.onsuccess = () => { console.log(`IndexedDB ${name} deleted`); resolve(); };
        req.onerror = () => { console.warn(`Failed to delete IndexedDB ${name}:`, req.error); resolve(); };
        req.onblocked = () => { console.warn(`IndexedDB delete ${name} blocked`); resolve(); };
      });
    } catch (e) { console.warn(`Failed to delete IndexedDB ${name}:`, e); }
  }
  // PlexiSum keeps drafts, offline workbook bytes and per-workbook WALs in
  // browser-wide databases outside the chat cache family. They hold private
  // workbook content from whoever was signed in, so sign-out drops them too.
  try { await clearPlexisumLocalData(); } catch (e) { console.warn("Failed to clear PlexiSum local data:", e); }
  try { ratchetIntervalCache.clear(); } catch {}
  try { if (window.PlexiCrypto?.clear) window.PlexiCrypto.clear(); } catch {}
  try { localStorage.removeItem(URL_PREVIEW_CACHE_KEY); } catch (e) { console.warn("Failed to clear URL preview cache:", e); }
  try {
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("plexichat") && key !== "plexichat_server_url" && key !== "plexichat_server_address") keysToRemove.push(key);
    }
    keysToRemove.forEach((key) => localStorage.removeItem(key));
  } catch (e) { console.warn("Failed to clear localStorage:", e); }
  console.log("[clearCache] All caches cleared");
}

export async function clearCachedRelationshipsImpl(appState, getRelationshipStorageKey) {
  try {
    localStorage.removeItem(getRelationshipStorageKey());
    localStorage.removeItem("plexichat_relationships");
    const toRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("plexichat_relationships")) toRemove.push(k);
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch {}
  if (!appState.db) return true;
  if (appState.db.objectStoreNames.contains(RELATIONSHIP_STORE)) {
    return new Promise((resolve) => {
      const tx = appState.db.transaction(RELATIONSHIP_STORE, "readwrite");
      const store = tx.objectStore(RELATIONSHIP_STORE);
      const req = store.clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      req.onerror = () => resolve(false);
    });
  }
  return new Promise((resolve) => {
    const tx = appState.db.transaction("users", "readwrite");
    const store = tx.objectStore("users");
    const req = store.openCursor();
    req.onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        if (cursor.value && cursor.value._is_relationship) cursor.delete();
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
}
