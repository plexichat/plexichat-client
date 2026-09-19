// @ts-check
/**
 * Fail-closed client-side cache encryption.
 *
 * PlexiCrypto must never silently degrade to plaintext: encrypt() throws
 * while uninitialized, init() without a userId + session token refuses to
 * claim a ready state (logging the reason exactly once per page session),
 * and cacheMessages refuses to write any batch when encryption is
 * unavailable. Root cause and consequence are reported as ONE consolidated
 * error so a degraded session is loud but not noisy. Once a token is
 * available, cache writes carry an ENC:C2: ciphertext copy and reads
 * decrypt it back.
 *
 * These tests load the REAL source modules (crypto.js / state.js) into a
 * blank page and drive the actual code paths — the crypto layer itself is
 * never mocked. Only the surrounding app state (AppState / PlexiAPI) is
 * stubbed where cacheMessages needs it.
 */
const path = require('node:path');
const esbuild = require('esbuild');
const { test, expect } = require('@playwright/test');

const JS_DIR = path.join(__dirname, '..', '..', 'src', 'js');

// state.js is an ES module with relative imports, so the blank-page harness
// cannot load it as a classic script. Bundle it to IIFE once (the same real
// sources, no mocks) and inject the bundle instead. The wrapper re-exports
// the namespaced DB-name helper so a test can keep its stubbed AppState.db
// aligned with the name ensureDbForCurrentUser() expects.
let stateBundle = null;
function getStateBundle() {
    if (!stateBundle) {
        stateBundle = esbuild.buildSync({
            stdin: {
                contents: [
                    "import './state.js';",
                    "import { getNamespacedDBName } from './state-helpers.js';",
                    'export const namespacedDbName = (appState) => getNamespacedDBName(appState);',
                ].join('\n'),
                resolveDir: JS_DIR,
                sourcefile: 'state-test-entry.js',
                loader: 'js',
            },
            bundle: true,
            format: 'iife',
            globalName: '__stateTest',
            platform: 'browser',
            write: false,
        }).outputFiles[0].text;
    }
    return stateBundle;
}

test.describe('fail-closed cache encryption', () => {
    test.beforeEach(async ({ page }) => {
        // Establish a secure context: crypto.subtle (needed to derive the
        // session key) is unavailable on about:blank / data: origins. The app
        // origin (127.0.0.1) is trustworthy, so land on a scriptless asset
        // there first, then replace the document before any app code runs.
        await page.goto('/robots.txt').catch(() => {});
        await page.setContent('<!doctype html><html><body></body></html>');
        // In-page helper: runs a body with console.error captured, so tests
        // can assert exactly how loudly a degraded session complains.
        await page.addScriptTag({
            content: `
                window.__captureErrors = async (body) => {
                    const errors = [];
                    const originalError = console.error;
                    console.error = (...args) => errors.push(args.join(' '));
                    // Live handle so test bodies can snapshot error state at
                    // intermediate points, not just at the end.
                    window.__capturedErrors = errors;
                    try {
                        const value = await body();
                        return { value, errors };
                    } finally {
                        console.error = originalError;
                    }
                };
                // state.js publishes the SAME object it closes over
                // (window.AppState = AppState), so a stub must MUTATE that
                // object. Replacing window.AppState would leave the module
                // functions reading the original, empty one.
                window.__stubAppState = (patch) =>
                    Object.assign(window.AppState, patch);
                // Minimal fake IndexedDB: records writes, serves count/cursor
                // reads, and settles transactions on the next microtask (the
                // real code assigns tx.oncomplete synchronously after calling
                // transaction()). Must live in the page: cacheMessages and
                // getCachedMessages run inside page.evaluate bodies.
                window.__fakeDb = ({ puts = null, records = [] } = {}) => {
                    const store = {
                        put(record) {
                            if (puts) puts.push(record);
                            return {};
                        },
                        delete() {
                            return {};
                        },
                        index() {
                            return {
                                count() {
                                    const req = { result: records.length };
                                    queueMicrotask(() => {
                                        if (req.onsuccess) req.onsuccess();
                                    });
                                    return req;
                                },
                                openCursor() {
                                    const req = {};
                                    let i = 0;
                                    const step = () => {
                                        const value = records[i];
                                        const cursor =
                                            value === undefined
                                                ? null
                                                : {
                                                      value,
                                                      delete() {},
                                                      continue() {
                                                          i += 1;
                                                          queueMicrotask(step);
                                                      },
                                                  };
                                        if (req.onsuccess) {
                                            req.onsuccess({
                                                target: { result: cursor },
                                            });
                                        }
                                    };
                                    queueMicrotask(step);
                                    return req;
                                },
                            };
                        },
                    };
                    return {
                        objectStoreNames: { contains: () => true },
                        transaction() {
                            const tx = { objectStore: () => store, error: null };
                            queueMicrotask(() => {
                                if (tx.oncomplete) tx.oncomplete();
                            });
                            return tx;
                        },
                    };
                };
            `,
        });
        // Classic scripts (window globals), loaded in dependency order.
        await page.addScriptTag({ path: path.join(JS_DIR, 'crypto.js') });
        await page.addScriptTag({ content: getStateBundle() });
    });

    test('encrypt() throws while uninitialized — no plaintext fallback', async ({ page }) => {
        const { value: outcome } = await page.evaluate(() =>
            window.__captureErrors(async () => {
                try {
                    await window.PlexiCrypto.encrypt('top secret');
                    return { threw: false };
                } catch (e) {
                    return { threw: true, message: String(e.message || e) };
                }
            }),
        );
        expect(outcome.threw).toBe(true);
        expect(outcome.message).toContain('refusing to emit plaintext');
    });

    test('init() without a token refuses ready state and logs the reason once', async ({ page }) => {
        const { value: result } = await page.evaluate(() =>
            window.__captureErrors(async () => {
                const first = await window.PlexiCrypto.init('user-1', null);
                const second = await window.PlexiCrypto.init('user-1', '');
                const third = await window.PlexiCrypto.init('user-1', undefined);
                return {
                    first,
                    second,
                    third,
                    ready: window.PlexiCrypto.isReady(),
                };
            }),
        );
        expect(result.first).toBe(false);
        expect(result.second).toBe(false);
        expect(result.third).toBe(false);
        expect(result.ready).toBe(false);
    });

    test('init() logs the missing-credentials reason exactly once across retries', async ({ page }) => {
        const { errors } = await page.evaluate(() =>
            window.__captureErrors(async () => {
                await window.PlexiCrypto.init('user-1', null);
                await window.PlexiCrypto.init('user-1', null);
                await window.PlexiCrypto.init('user-1', '');
                return null;
            }),
        );
        const count = errors.filter((line) =>
            line.includes('init requires a userId and session token')).length;
        expect(count).toBe(1);
    });

    test('init() re-arms the warning after a failed credentialed attempt', async ({ page }) => {
        const { value: result } = await page.evaluate(() =>
            window.__captureErrors(async () => {
                // Phase 1: degraded (no token) — the reason logs once.
                await window.PlexiCrypto.init('user-1', null);
                const afterDegraded = [...window.__capturedErrors];

                // Phase 2: a credentialed attempt FAILS (simulated WebCrypto
                // failure in the derive step). This must re-arm the warning
                // so a later no-token call is a fresh, reportable condition.
                const origDerive = window.PlexiCrypto._deriveKeyFromToken;
                window.PlexiCrypto._deriveKeyFromToken = async () => {
                    throw new Error('simulated derive failure');
                };
                const credFailed = await window.PlexiCrypto.init('user-1', 'token-1');
                window.PlexiCrypto._deriveKeyFromToken = origDerive;
                const afterFailed = [...window.__capturedErrors];

                // Phase 3: degraded again — must log the reason once more.
                await window.PlexiCrypto.init('user-1', null);
                const afterRedegraded = [...window.__capturedErrors];

                const missingCred = (snap) =>
                    snap.filter((line) =>
                        line.includes('init requires a userId and session token')).length;
                const initFailed = (snap) =>
                    snap.filter((line) => line.includes('Initialization failed')).length;
                return {
                    credFailed,
                    ready: window.PlexiCrypto.isReady(),
                    afterDegraded: missingCred(afterDegraded),
                    afterFailedMissing: missingCred(afterFailed),
                    afterFailedInit: initFailed(afterFailed),
                    afterRedegraded: missingCred(afterRedegraded),
                };
            }),
        );
        expect(result.credFailed).toBe(false);
        expect(result.ready).toBe(false);
        // Phase 1 logged once; the failed credentialed attempt added only its
        // own "Initialization failed" error, not a duplicate credential one...
        expect(result.afterDegraded).toBe(1);
        expect(result.afterFailedMissing).toBe(1);
        expect(result.afterFailedInit).toBe(1);
        // ...and the re-armed flag makes phase 3 log the reason again.
        expect(result.afterRedegraded).toBe(2);
    });

    test('init() with a session token enables an encrypt/decrypt round-trip', async ({ page }) => {
        const { value: result } = await page.evaluate(() =>
            window.__captureErrors(async () => {
                const ready = await window.PlexiCrypto.init('user-1', 'session-token-abc');
                const ciphertext = await window.PlexiCrypto.encrypt({
                    content: 'hello world',
                });
                const decrypted = await window.PlexiCrypto.decrypt(ciphertext);
                return {
                    ready,
                    prefix: ciphertext.slice(0, 7),
                    decrypted,
                    isReadyAfter: window.PlexiCrypto.isReady(),
                };
            }),
        );
        expect(result.ready).toBe(true);
        expect(result.isReadyAfter).toBe(true);
        expect(result.prefix).toBe('ENC:C2:');
        expect(result.decrypted).toEqual({ content: 'hello world' });
    });

    test('cacheMessages refuses a batch when no token is available — one consolidated error', async ({ page }) => {
        const { value: result } = await page.evaluate(() =>
            window.__captureErrors(async () => {
                const puts = [];
                window.__stubAppState({ currentUser: { id: 'user-1' } });
                window.__stubAppState({
                    db: window.__fakeDb({ puts }),
                    _dbName: window.__stateTest.namespacedDbName(window.AppState),
                });
                window.PlexiAPI = { getToken: () => null };

                await window.cacheMessages('channel-1', [
                    { id: 'm1', content: 'secret' },
                ]);
                const errorsAfterFirst = [...window.__capturedErrors];
                await window.cacheMessages('channel-1', [
                    { id: 'm2', content: 'also secret' },
                ]);
                return {
                    puts: puts.length,
                    errorsAfterFirst,
                    errorsAfterSecond: [...window.__capturedErrors],
                };
            }),
        );
        expect(result.puts).toBe(0);
        // Root cause is reported once (init's missing-credentials error)...
        expect(
            result.errorsAfterFirst.filter((line) =>
                line.includes('init requires a userId and session token')).length,
        ).toBe(1);
        // ...and the refusal is NOT repeated on top of it (single signal)...
        expect(
            result.errorsAfterFirst.filter((line) => line.includes('refusing to cache')).length,
        ).toBe(0);
        // ...nor does the second batch add anything.
        expect(result.errorsAfterSecond.length).toBe(result.errorsAfterFirst.length);
    });

    test('cacheMessages logs the refusal once when crypto is unavailable for another reason', async ({ page }) => {
        const { value: result } = await page.evaluate(() =>
            window.__captureErrors(async () => {
                const puts = [];
                window.__stubAppState({ currentUser: { id: 'user-1' } });
                window.__stubAppState({
                    db: window.__fakeDb({ puts }),
                    _dbName: window.__stateTest.namespacedDbName(window.AppState),
                });
                // No PlexiAPI stub: the lazy-init gate is skipped entirely, so
                // no credential error fires and the refusal is the only signal.

                await window.cacheMessages('channel-1', [
                    { id: 'm1', content: 'secret' },
                ]);
                const errorsAfterFirst = [...window.__capturedErrors];
                await window.cacheMessages('channel-1', [
                    { id: 'm2', content: 'also secret' },
                ]);
                return {
                    puts: puts.length,
                    errorsAfterFirst,
                    errorsAfterSecond: [...window.__capturedErrors],
                };
            }),
        );
        expect(result.puts).toBe(0);
        expect(
            result.errorsAfterFirst.filter((line) => line.includes('refusing to cache')).length,
        ).toBe(1);
        // Repeat batches stay silent — no per-write spam.
        expect(
            result.errorsAfterSecond.filter((line) => line.includes('refusing to cache')).length,
        ).toBe(1);
    });

    test('cacheMessages encrypts batches once a token is available', async ({ page }) => {
        const { value: result } = await page.evaluate(() =>
            window.__captureErrors(async () => {
                const puts = [];
                window.__stubAppState({ currentUser: { id: 'user-1' } });
                window.__stubAppState({
                    db: window.__fakeDb({ puts }),
                    _dbName: window.__stateTest.namespacedDbName(window.AppState),
                });
                window.PlexiAPI = { getToken: () => 'session-token-abc' };

                await window.cacheMessages('channel-1', [
                    { id: 'm1', content: 'secret' },
                ]);
                const record = puts[0] || {};
                return {
                    putCount: puts.length,
                    channelId: record.channel_id,
                    // C1: the plaintext content must never be written at rest.
                    plaintextStripped: !('content' in record),
                    encryptedPrefix: record._encrypted_content
                        ? record._encrypted_content.slice(0, 7)
                        : null,
                };
            }),
        );
        expect(result.putCount).toBe(1);
        expect(result.channelId).toBe('channel-1');
        expect(result.plaintextStripped).toBe(true);
        expect(result.encryptedPrefix).toBe('ENC:C2:');
    });

    test('getCachedMessages decrypts ENC:C2: entries back to the original content', async ({ page }) => {
        const { value: result } = await page.evaluate(() =>
            window.__captureErrors(async () => {
                window.__stubAppState({ currentUser: { id: 'user-1' }, db: null });
                window.PlexiAPI = { getToken: () => 'session-token-abc' };
                await window.PlexiCrypto.init('user-1', 'session-token-abc');
                const ciphertext = await window.PlexiCrypto.encrypt('hello from cache');

                window.__stubAppState({
                    db: window.__fakeDb({
                        records: [
                            {
                                id: 'm1',
                                channel_id: 'channel-1',
                                content: 'hello from cache',
                                _encrypted_content: ciphertext,
                                created_at: 100,
                            },
                        ],
                    }),
                    _dbName: window.__stateTest.namespacedDbName(window.AppState),
                });
                const messages = await window.getCachedMessages('channel-1');
                return messages.map((m) => ({ id: m.id, content: m.content }));
            }),
        );
        expect(result).toEqual([{ id: 'm1', content: 'hello from cache' }]);
    });
});
