import test from 'node:test';
import assert from 'node:assert/strict';

import {
    buildWorkerSource,
    isRunnableInBrowser,
} from '../../src/js/plexiscript/runtime.js';

test('buildWorkerSource embeds user code as a strict function body', () => {
    const src = buildWorkerSource('console.log("hi");', 1000);
    assert.ok(src.includes('new Function('));
    assert.ok(src.includes('console.log('));
    assert.ok(src.includes('use strict'));
    assert.ok(src.includes('setTimeout'));
    assert.ok(src.includes('__fn(__console'));
});

test('buildWorkerSource produces syntactically valid worker source', () => {
    const src = buildWorkerSource("console.log('a\\'b');", 1000);
    // The generated worker program must be parseable JavaScript.
    assert.doesNotThrow(() => new Function(src));
});

test('buildWorkerSource shadows network and spawn globals to undefined', () => {
    const src = buildWorkerSource('console.log("hi");', 1000);
    for (const globalName of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'navigator', 'indexedDB', 'self']) {
        assert.ok(src.includes(globalName), `missing param declaration for ${globalName}`);
    }
    // The invocation passes `undefined` for every blocked global (console + 16).
    assert.ok(src.includes('__console, undefined, undefined'));
});

test('buildWorkerSource declares one undefined arg per blocked global', () => {
    const src = buildWorkerSource('1;', 1000);
    const undefinedCount = (src.match(/undefined/g) || []).length;
    // 16 blocked globals → at least 16 `undefined` arguments.
    assert.ok(undefinedCount >= 16, `expected >= 16 undefined args, got ${undefinedCount}`);
});

/** Run the generated worker program with a mock `self`, capturing messages. */
function runWorkerSource(source) {
    const src = buildWorkerSource(source, 1000);
    const messages = [];
    const fakeSelf = { postMessage: (message) => messages.push(message), close: () => {} };
    // The worker program only needs `self` and the timer functions.
    new Function('self', 'setTimeout', 'clearTimeout', src)(fakeSelf, setTimeout, clearTimeout);
    return messages;
}

test('console.error streams as stderr, never the fatal error event', () => {
    // A console.error line used to arrive as the same `error` event the main
    // thread treats as the fatal stop signal, so one logged error ended the
    // run early and dropped the output after it.
    const messages = runWorkerSource('console.error("boom"); console.log("after");');
    const types = messages.map((m) => m.type);
    assert.deepEqual(
        messages.find((m) => m.type === 'stderr'),
        { type: 'stderr', message: 'boom' },
    );
    assert.ok(!types.includes('error'), 'console.error must not post the fatal error event');
    assert.ok(messages.some((m) => m.type === 'log' && m.message === 'after'), 'output after console.error is lost');
    assert.equal(types[types.length - 1], 'done');
});

test('a thrown error still posts the fatal error event then done', () => {
    const messages = runWorkerSource('throw new Error("nope");');
    const types = messages.map((m) => m.type);
    assert.ok(types.includes('error'), 'a thrown error should post the fatal error event');
    assert.equal(types[types.length - 1], 'done');
});

test('isRunnableInBrowser only allows JS-family languages', () => {
    assert.equal(isRunnableInBrowser('javascript'), true);
    assert.equal(isRunnableInBrowser('typescript'), true);
    assert.equal(isRunnableInBrowser('json'), true);
    assert.equal(isRunnableInBrowser('python'), false);
    assert.equal(isRunnableInBrowser('plaintext'), false);
});
