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

test('isRunnableInBrowser only allows JS-family languages', () => {
    assert.equal(isRunnableInBrowser('javascript'), true);
    assert.equal(isRunnableInBrowser('typescript'), true);
    assert.equal(isRunnableInBrowser('json'), true);
    assert.equal(isRunnableInBrowser('python'), false);
    assert.equal(isRunnableInBrowser('plaintext'), false);
});
