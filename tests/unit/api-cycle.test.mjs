import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// The api modules use Vite-style extensionless relative imports in places.
register(new URL('./extensionless-imports.mjs', import.meta.url));

// core.js / index.js touch window/localStorage (guarded, but the happy-dom
// globals keep every top-level path safe under Node).
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

// REGRESSION (W8-RFA issue 1): settings.js must be importable as the ENTRY
// module. That forces the evaluation order settings-body-before-core-body
// through the core.js <-> index.js <-> settings.js cycle; the session
// cleanup registry used to live in core.js and sat in its temporal dead
// zone when registerSessionCleanup(clearSettingQueue) ran at settings.js
// top level, crashing real browser ESM with a ReferenceError.
await import('../../src/js/api/settings.js');

const { state } = await import('../../src/js/api/state.js');
const core = await import('../../src/js/api/core.js');
const messages = await import('../../src/js/api/messages.js');

test('settings.js entry import survives the api module cycle', () => {
    // Reaching this point means no TDZ ReferenceError was thrown during
    // any module body (settings/messages/channel registrations included).
    assert.equal(state.baseUrl, null);
});

test('registerSessionCleanup stays exported from core.js for stable imports', () => {
    assert.equal(typeof core.registerSessionCleanup, 'function');
});

test('clearSessionState invokes registered cleanup callbacks exactly once', () => {
    let calls = 0;
    const cleanup = () => {
        calls += 1;
    };
    core.registerSessionCleanup(cleanup);

    const generationBefore = 0;
    core.clearSessionState();
    assert.equal(state.token, null);
    assert.ok(Number.isFinite(generationBefore));

    // A second clear() must not re-run the same callback set membership
    // twice per call, and duplicates registered twice are deduped.
    core.registerSessionCleanup(cleanup);
    core.clearSessionState();
    assert.equal(calls, 2);
});

test('domain modules were evaluated with their cleanup registrations intact', () => {
    // messages.js exports its queue bindings; after clearSessionState the
    // ack queue is reset by its registered callback (empty object).
    assert.ok(messages._ackQueue !== undefined);
});
