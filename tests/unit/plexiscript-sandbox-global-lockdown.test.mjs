// The PlexiScript run/debug workers are the only place user code executes in
// the browser. Shadowing dangerous names as `new Function` parameters is not a
// boundary: in a worker `self === globalThis`, so user code can still reach the
// real capabilities via `globalThis.fetch` or
// `(function(){}).constructor("return fetch")()`. These tests execute the
// generated worker sources in a worker-like VM context (self === globalThis)
// and assert the capabilities are gone, while output still streams.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { buildWorkerSource, buildGlobalLockdownSource } from '../../src/js/plexiscript/runtime.js';
import { buildDebugWorkerSource } from '../../src/js/plexiscript/debugger.js';

/**
 * A VM context whose global object carries the capabilities a real worker
 * exposes, with `self` bound to that same global object.
 * @returns {{ sandbox: object, messages: Array<{type: string, message: string}> }}
 */
function createWorkerContext() {
    const messages = [];
    const sandbox = {
        setTimeout,
        clearTimeout,
        postMessage: (message) => messages.push(message),
        close: () => {},
        fetch: () => { throw new Error('network reached'); },
        XMLHttpRequest: function () {},
        WebSocket: function () {},
        EventSource: function () {},
        importScripts: () => { throw new Error('importScripts reached'); },
        navigator: { userAgent: 'probe' },
        indexedDB: {},
        caches: {},
        Worker: function () {},
        SharedWorker: function () {},
        BroadcastChannel: function () {},
        WebTransport: function () {},
        Request: function () {},
        Response: function () {},
        Headers: function () {},
    };
    vm.createContext(sandbox);
    // In a dedicated worker the global object and `self` are the same object.
    vm.runInContext('self = globalThis;', sandbox);
    return { sandbox, messages };
}

function logsOf(messages) {
    return messages.filter((m) => m.type === 'log').map((m) => m.message);
}

// Every probe must print "undefined". `globalThis.fetch` and the Function
// constructor both bypass parameter shadowing; the rest check that the
// lockdown also covers capabilities the run path never listed as parameters.
const ESCAPE_PROBES = [
    'console.log(typeof globalThis.fetch);',
    'console.log(typeof (function(){}).constructor("return fetch")());',
    'console.log(typeof globalThis.importScripts);',
    'console.log(typeof globalThis.indexedDB);',
    'console.log(typeof globalThis.Worker);',
    'console.log(typeof globalThis.navigator);',
].join('\n');

test('run worker: capabilities are unreachable through the real global object', () => {
    const { sandbox, messages } = createWorkerContext();
    vm.runInContext(buildWorkerSource(ESCAPE_PROBES, 1000), sandbox);
    assert.deepEqual(logsOf(messages), new Array(6).fill('undefined'));
});

test('debug worker: capabilities are unreachable through the real global object', () => {
    const { sandbox, messages } = createWorkerContext();
    vm.runInContext(buildDebugWorkerSource(), sandbox);
    sandbox.onmessage({ data: { instrumented: ESCAPE_PROBES } });
    assert.deepEqual(logsOf(messages), new Array(6).fill('undefined'));
});

test('run worker: normal output still streams and finishes', () => {
    const { sandbox, messages } = createWorkerContext();
    vm.runInContext(buildWorkerSource('console.log("hello"); 1 + 1;', 1000), sandbox);
    assert.equal(messages[0].type, 'log');
    assert.equal(messages[0].message, 'hello');
    assert.equal(messages[messages.length - 1].type, 'done');
});

test('lockdown walks the prototype chain, not just own properties', () => {
    // In a real worker most Web APIs live on WorkerGlobalScope.prototype, so a
    // plain own-property walk would miss them. Run the lockdown against an
    // ordinary prototype chain and assert the inherited capability is gone.
    const proto = { fetch: () => { throw new Error('network reached'); } };
    const scope = Object.create(proto);
    scope.postMessage = () => {};
    new Function('self', buildGlobalLockdownSource(['fetch', 'self', 'globalThis']))(scope);
    assert.equal(typeof scope.fetch, 'undefined');
    assert.equal(typeof proto.fetch, 'undefined');
    // `self` is never removed: it is the worker's output path.
    assert.equal(scope.postMessage instanceof Function, true);
});
