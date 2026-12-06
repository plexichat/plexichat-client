/**
 * Pins the contract of the never-throwing storage helpers: a write reports
 * whether it persisted, and a JSON read degrades to its fallback instead of
 * throwing inside whatever surface happened to read the key.
 */
import assert from "node:assert/strict";
import test from "node:test";

const STORAGE_URL = new URL("../../src/js/storage.js", import.meta.url);

function memoryArea() {
    const values = new Map();
    return {
        getItem: (key) => (values.has(key) ? values.get(key) : null),
        setItem: (key, value) => values.set(key, String(value)),
        removeItem: (key) => values.delete(key),
    };
}

function refusedArea() {
    const refuse = () => {
        throw new Error("SecurityError: the operation is insecure");
    };
    return { getItem: refuse, setItem: refuse, removeItem: refuse };
}

async function withAreas(local, session, run) {
    const before = {
        local: globalThis.localStorage,
        session: globalThis.sessionStorage,
    };
    globalThis.localStorage = local;
    globalThis.sessionStorage = session;
    try {
        await run();
    } finally {
        globalThis.localStorage = before.local;
        globalThis.sessionStorage = before.session;
    }
}

const helpers = () => import(STORAGE_URL.href);

test("writeStorage reports a value it stored", async () => {
    const area = memoryArea();
    await withAreas(area, area, async () => {
        const { readStorage, writeStorage } = await helpers();
        assert.equal(writeStorage("plexichat-key", "value"), true);
        assert.equal(readStorage("plexichat-key"), "value");
    });
});

test("writeStorage reports a refused store instead of throwing", async () => {
    const refused = refusedArea();
    await withAreas(refused, refused, async () => {
        const { writeStorage } = await helpers();
        assert.equal(writeStorage("plexichat-key", "value"), false);
    });
});

test("readJsonStorage parses a stored value", async () => {
    const area = memoryArea();
    area.setItem("plexichat-json", JSON.stringify(["a", 1, true]));
    await withAreas(area, area, async () => {
        const { readJsonStorage } = await helpers();
        assert.deepEqual(readJsonStorage("plexichat-json", null, []), ["a", 1, true]);
    });
});

test("readJsonStorage falls back on corrupt, missing and refused values", async () => {
    const area = memoryArea();
    area.setItem("plexichat-corrupt", '["a", ');
    await withAreas(area, area, async () => {
        const { readJsonStorage } = await helpers();
        assert.deepEqual(readJsonStorage("plexichat-corrupt", null, []), []);
        assert.deepEqual(readJsonStorage("plexichat-absent", null, []), []);
        assert.equal(readJsonStorage("plexichat-absent", null, "fallback"), "fallback");
    });

    const refused = refusedArea();
    await withAreas(refused, refused, async () => {
        const { readJsonStorage } = await helpers();
        assert.deepEqual(readJsonStorage("plexichat-anything", null, []), []);
    });
});

test("writeSessionStorage keeps its boolean contract", async () => {
    const area = memoryArea();
    await withAreas(area, area, async () => {
        const { writeSessionStorage } = await helpers();
        assert.equal(writeSessionStorage("plexichat-session", "value"), true);
    });

    const refused = refusedArea();
    await withAreas(refused, refused, async () => {
        const { writeSessionStorage } = await helpers();
        assert.equal(writeSessionStorage("plexichat-session", "value"), false);
    });
});
