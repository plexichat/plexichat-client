/**
 * Regression tests for the bounded, account-scoped JSON-read memo in
 * src/js/storage.js. The hot path this protects is channel selection, which
 * reads `plexichat-recent-dms` twice in one action with a write in between.
 *
 * The tests pin four things: repeated reads do not re-read/re-parse, writes and
 * account switches invalidate, the cache stays bounded, and every existing
 * storage guard still runs on a miss.
 */
import assert from "node:assert/strict";
import test from "node:test";

const STORAGE_URL = new URL("../../src/js/storage.js", import.meta.url);

function countingArea(initial = {}) {
  const values = new Map(Object.entries(initial));
  const counts = { get: 0, set: 0, remove: 0 };
  return {
    counts,
    raw: values,
    getItem(k) { counts.get++; return values.has(k) ? values.get(k) : null; },
    setItem(k, v) { counts.set++; values.set(k, String(v)); },
    removeItem(k) { counts.remove++; values.delete(k); },
  };
}

// Install a minimal window BEFORE importing the module so its guarded
// cross-tab `storage` listener registers against our stub.
const storageListeners = [];
const appState = { currentUser: { id: "user-A" } };
globalThis.window = {
  AppState: appState,
  addEventListener(type, fn) {
    if (type === "storage") storageListeners.push(fn);
  },
};

const {
  readJsonStorage,
  writeStorage,
  writeJsonStorage,
  removeStorage,
  MAX_STORED_VALUE_LENGTH,
  JSON_READ_CACHE_CAP,
  jsonReadCacheStats,
} = await import(STORAGE_URL.href);

function useArea(area, run) {
  const before = { local: globalThis.localStorage, session: globalThis.sessionStorage };
  globalThis.localStorage = area;
  globalThis.sessionStorage = area;
  try {
    return run();
  } finally {
    globalThis.localStorage = before.local;
    globalThis.sessionStorage = before.session;
  }
}

function setAccount(id) {
  appState.currentUser = id == null ? null : { id };
}

/** Run `fn` while counting global JSON.parse calls, then restore it. */
function countParses(fn) {
  const real = JSON.parse;
  let count = 0;
  JSON.parse = function (...args) { count++; return real.apply(this, args); };
  try {
    const result = fn();
    return { result, count };
  } finally {
    JSON.parse = real;
  }
}

test("repeated reads of the same key do not re-read or re-parse", () => {
  jsonReadCacheStats.reset();
  setAccount("user-A");
  const key = "plexichat-recent-dms";
  const area = countingArea({ [key]: JSON.stringify(["a", "b"]) });
  useArea(area, () => {
    assert.deepEqual(readJsonStorage(key, null, []), ["a", "b"]);
    const getAfterFirst = area.counts.get;
    const { count } = countParses(() => {
      for (let i = 0; i < 200; i++) {
        assert.deepEqual(readJsonStorage(key, null, []), ["a", "b"]);
      }
    });
    assert.equal(area.counts.get - getAfterFirst, 0, "no extra localStorage.getItem");
    assert.equal(count, 0, "no extra JSON.parse");
    assert.equal(jsonReadCacheStats.hits, 200);
    assert.equal(jsonReadCacheStats.misses, 1);
    assert.equal(jsonReadCacheStats.size, 1);
  });
});

test("a write of the same key invalidates the memo (read-write-read)", () => {
  jsonReadCacheStats.reset();
  setAccount("user-A");
  const key = "plexichat-recent-dms";
  const area = countingArea({ [key]: JSON.stringify(["old"]) });
  useArea(area, () => {
    assert.deepEqual(readJsonStorage(key, null, []), ["old"]);
    assert.deepEqual(readJsonStorage(key, null, []), ["old"]); // memo hit
    writeStorage(key, JSON.stringify(["new", "value"]));
    assert.deepEqual(readJsonStorage(key, null, []), ["new", "value"]);
    assert.ok(jsonReadCacheStats.invalidations >= 1);
    assert.equal(area.counts.get, 2, "only the initial read and the post-write read hit storage");
  });
});

test("writeJsonStorage and removeStorage invalidate the memo", () => {
  jsonReadCacheStats.reset();
  setAccount("user-A");
  const key = "plexichat-write-json";
  const area = countingArea({ [key]: JSON.stringify([1]) });
  useArea(area, () => {
    assert.deepEqual(readJsonStorage(key, null, []), [1]);
    writeJsonStorage(key, [2, 3]);
    assert.deepEqual(readJsonStorage(key, null, []), [2, 3]);
    removeStorage(key);
    assert.deepEqual(readJsonStorage(key, null, ["fallback"]), ["fallback"]);
  });
});

test("switching accounts never serves another account's parsed value", () => {
  jsonReadCacheStats.reset();
  const key = "plexichat-recent-dms";
  const area = countingArea({ [key]: JSON.stringify(["account-A"]) });
  useArea(area, () => {
    setAccount("user-A");
    assert.deepEqual(readJsonStorage(key, null, []), ["account-A"]);
    assert.equal(jsonReadCacheStats.size, 1);

    // Another account signs in. localStorage still holds the old raw value,
    // but the memo from the previous account must not be reused.
    area.raw.set(key, JSON.stringify(["account-B"]));
    setAccount("user-B");
    const { count } = countParses(() => {
      assert.deepEqual(readJsonStorage(key, null, []), ["account-B"]);
    });
    assert.equal(count, 1, "account switch forces a fresh parse");
    assert.ok(jsonReadCacheStats.accountClears >= 1);
  });
});

test("memo is bounded and evicts least-recently-used entries", () => {
  jsonReadCacheStats.reset();
  setAccount("user-A");
  const area = countingArea();
  const total = JSON_READ_CACHE_CAP + 8;
  for (let i = 0; i < total; i++) area.raw.set("k" + i, String(i));
  useArea(area, () => {
    for (let i = 0; i < total; i++) {
      assert.equal(readJsonStorage("k" + i, null, -1), i);
    }
    assert.equal(jsonReadCacheStats.size, JSON_READ_CACHE_CAP);

    const beforeOld = area.counts.get;
    assert.equal(readJsonStorage("k0", null, -1), 0, "oldest key was evicted");
    assert.equal(area.counts.get, beforeOld + 1);

    const beforeNew = area.counts.get;
    assert.equal(readJsonStorage("k" + (total - 1), null, -1), total - 1, "newest key retained");
    assert.equal(area.counts.get, beforeNew, "newest key is still a memo hit");
  });
});

test("guards still run on a miss: corrupt, pollution, oversize, validator", () => {
  jsonReadCacheStats.reset();
  setAccount("user-A");
  const area = countingArea();
  area.raw.set("corrupt", "[oops");
  area.raw.set("polluted", '{"__proto__":{"role":"admin"}}');
  area.raw.set("huge", "x".repeat(MAX_STORED_VALUE_LENGTH + 1));
  useArea(area, () => {
    assert.deepEqual(readJsonStorage("corrupt", null, ["fb"]), ["fb"]);
    assert.equal(area.raw.has("corrupt"), false, "corrupt key removed");

    assert.deepEqual(readJsonStorage("polluted", null, ["fb"]), ["fb"]);
    assert.equal(area.raw.has("polluted"), false, "prototype-pollution key removed");

    assert.deepEqual(readJsonStorage("huge", null, ["fb"]), ["fb"]);
    assert.equal(area.raw.has("huge"), false, "oversized key removed");
    assert.equal(jsonReadCacheStats.size, 0, "no fallback/poisoned value cached");

    // Validated reads keep the validator running on every call and are never
    // memoized, so a stateful or per-caller validator cannot be bypassed.
    const validator = (v) => v > 10;
    area.raw.set("validated", "5");
    assert.equal(readJsonStorage("validated", validator, -1), -1);
    area.raw.set("validated", "50");
    assert.equal(readJsonStorage("validated", validator, -1), 50);
    assert.equal(jsonReadCacheStats.size, 0);
  });
});

test("a caller mutating a returned array cannot corrupt the memo", () => {
  jsonReadCacheStats.reset();
  setAccount("user-A");
  const key = "clone-key";
  const area = countingArea({ [key]: JSON.stringify([1, 2]) });
  useArea(area, () => {
    const first = readJsonStorage(key, null, []);
    first.push(3);
    assert.deepEqual(first, [1, 2, 3]);
    const second = readJsonStorage(key, null, []);
    assert.deepEqual(second, [1, 2], "cached value unaffected by caller mutation");
    assert.equal(area.counts.get, 1, "second read is still a memo hit");
  });
});

test("a cross-tab storage event invalidates the memo for that key", () => {
  jsonReadCacheStats.reset();
  setAccount("user-A");
  assert.ok(storageListeners.length > 0, "storage listener registered");
  const key = "cross-tab";
  const area = countingArea({ [key]: "1" });
  useArea(area, () => {
    assert.equal(readJsonStorage(key, null, 0), 1);
    assert.equal(readJsonStorage(key, null, 0), 1); // memo hit
    area.raw.set(key, "2");
    for (const fn of storageListeners) fn({ key });
    assert.equal(readJsonStorage(key, null, 0), 2, "cross-tab change is visible");
  });
});
