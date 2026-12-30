/**
 * Sandboxed in-browser runtime for Plexiscript.
 *
 * JavaScript/TypeScript run inside a Web Worker with no DOM/network access and
 * a hard execution timeout, so a runaway or hostile program cannot touch the
 * editor or the rest of the app. Output is captured from ``console.log`` /
 * ``console.error`` and streamed back to the terminal panel. Other languages
 * are reported as unsupported for in-browser execution.
 */

const RUN_TIMEOUT_MS = 5000;

/**
 * Globals that user code must not reach. Each is shadowed to ``undefined``
 * inside the sandbox so a program cannot make network requests, spawn nested
 * workers/contexts, or touch storage/APIs exposed on the worker global.
 * ``self`` is shadowed too (the worker helpers capture the real ``self`` in
 * their own outer scope, so they are unaffected).
 */
export const BLOCKED_GLOBALS = [
    'fetch',
    'XMLHttpRequest',
    'WebSocket',
    'EventSource',
    'importScripts',
    'navigator',
    'Request',
    'Response',
    'Headers',
    'indexedDB',
    'caches',
    'Worker',
    'SharedWorker',
    'BroadcastChannel',
    'WebTransport',
    'self',
];

/**
 * Build worker source that removes the blocked capabilities from the *real*
 * global object (and its prototype chain) before user code runs.
 *
 * Shadowing the names as function parameters is not a boundary on its own: in
 * a worker `self === globalThis`, so `globalThis.fetch` or
 * `(function(){}).constructor("return fetch")()` still reach the originals.
 * `self`/`globalThis` themselves cannot be removed (the output path is
 * `self.postMessage` and the global object is non-configurable), so every
 * capability hanging off them is redefined to `undefined` instead.
 *
 * @param {string[]} names
 * @returns {string}
 */
export function buildGlobalLockdownSource(names) {
    const removable = (names || []).filter((name) => name && name !== 'self' && name !== 'globalThis');
    return (
        "var __lockScope = self;\n" +
        "var __lockNames = " + JSON.stringify(removable) + ";\n" +
        "for (var __lockIndex = 0; __lockIndex < __lockNames.length; __lockIndex++) {\n" +
        "  for (var __lockHolder = __lockScope; __lockHolder; __lockHolder = Object.getPrototypeOf(__lockHolder)) {\n" +
        "    try {\n" +
        "      if (Object.prototype.hasOwnProperty.call(__lockHolder, __lockNames[__lockIndex])) {\n" +
        "        Object.defineProperty(__lockHolder, __lockNames[__lockIndex], { value: undefined, configurable: true, writable: false });\n" +
        "      }\n" +
        "    } catch (__lockError) {}\n" +
        "  }\n" +
        "}\n"
    );
}

/**
 * Build the worker source that executes `userSource` with captured console
 * output and a timeout guard. Exported for unit testing.
 * @param {string} userSource
 * @param {number} [timeoutMs]
 * @returns {string}
 */
export function buildWorkerSource(userSource, timeoutMs) {
    const timeout = Number(timeoutMs) || RUN_TIMEOUT_MS;
    // Serialize the user source into the worker body so it runs in isolation.
    // Serialize the user source into the worker body so it runs in isolation.
    // `"use strict"` makes `this` undefined in the user function, closing the
    // non-strict `this.fetch` / `this.self` escape hatch alongside the
    // shadowed globals below.
    const body = '"use strict";\n' + String(userSource == null ? "" : userSource);
    const params = ['console'].concat(BLOCKED_GLOBALS).join(', ');
    const args = ['__console']
        .concat(BLOCKED_GLOBALS.map(() => 'undefined'))
        .join(', ');
    const paramsLiteral = JSON.stringify(params);
    const bodyLiteral = JSON.stringify(body);
    return (
        "var __output = [];\n" +
        "function __post(t, m) { try { self.postMessage({ type: t, message: m }); } catch (e) {} }\n" +
        "var __console = {\n" +
        // ``console.error`` streams as ``stderr`` rather than ``error``: the
        // main thread treats an ``error`` event as the fatal stop signal, so
        // sending console.error as ``error`` ended the run (and printed
        // ``$ exit``) as soon as user code logged one, dropping the rest.
        "  log: function () { __post('log', Array.prototype.map.call(arguments, String).join(' ')); },\n" +
        "  error: function () { __post('stderr', Array.prototype.map.call(arguments, String).join(' ')); },\n" +
        "  warn: function () { __post('log', Array.prototype.map.call(arguments, String).join(' ')); },\n" +
        "  info: function () { __post('log', Array.prototype.map.call(arguments, String).join(' ')); },\n" +
        "  debug: function () { __post('log', Array.prototype.map.call(arguments, String).join(' ')); }\n" +
        "};\n" +
        buildGlobalLockdownSource(BLOCKED_GLOBALS) +
        "var __timer = setTimeout(function () { __post('error', 'Execution timed out after " + timeout + "ms'); self.close(); }, " + timeout + ");\n" +
        "try {\n" +
        "  var __fn = new Function(" + paramsLiteral + ", " + bodyLiteral + ");\n" +
        "  var __result = __fn(" + args + ");\n" +
        "  if (__result !== undefined) __post('log', String(__result));\n" +
        "  __post('done', '');\n" +
        "} catch (e) {\n" +
        "  __post('error', (e && e.message) ? e.message : String(e));\n" +
        "  __post('done', '');\n" +
        "} finally {\n" +
        "  clearTimeout(__timer);\n" +
        "}\n"
    );
}

const SUPPORTED_LANGUAGES = ["javascript", "typescript", "json"];

/**
 * Whether a language can be executed in the browser sandbox.
 * @param {string} language
 * @returns {boolean}
 */
export function isRunnableInBrowser(language) {
    return SUPPORTED_LANGUAGES.indexOf(language) !== -1;
}

/**
 * Execute `source` (JS/TS) in a sandboxed Web Worker and stream output events
 * to `onEvent({type, message})`. Resolves when the worker signals completion
 * or the timeout fires.
 *
 * The timeout is enforced on the *main thread* as well as inside the worker:
 * a synchronous `while(true){}` blocks the worker's own timer, so the main
 * thread terminates the worker directly after `timeoutMs`.
 *
 * @param {string} source
 * @param {{ onEvent?: Function, timeoutMs?: number }} [opts]
 * @returns {Promise<void>}
 */
export function runCodeSandboxed(source, opts) {
    opts = opts || {};
    const timeoutMs = Number(opts.timeoutMs) || RUN_TIMEOUT_MS;
    return new Promise(function (resolve) {
        if (typeof Worker === "undefined") {
            if (opts.onEvent) opts.onEvent({ type: "error", message: "Web Workers are unavailable in this environment." });
            resolve();
            return;
        }
        var blob = new Blob([buildWorkerSource(source, timeoutMs)], { type: "application/javascript" });
        var url = URL.createObjectURL(blob);
        var worker;
        var settled = false;
        var hardTimer = null;
        var finish = function () {
            if (settled) return;
            settled = true;
            if (hardTimer !== null) {
                clearTimeout(hardTimer);
                hardTimer = null;
            }
            // Terminate the worker: a completed worker stays alive (and holds
            // the blob) until it is terminated, so a user who runs code
            // repeatedly would leak one live Worker per run.
            try { if (worker) worker.terminate(); } catch {}
            try { URL.revokeObjectURL(url); } catch {}
            resolve();
        };
        try {
            worker = new Worker(url);
        } catch (e) {
            if (opts.onEvent) opts.onEvent({ type: "error", message: "Failed to start sandboxed worker: " + e.message });
            finish();
            return;
        }
        // Hard timeout: terminate the worker even if user code is stuck in a
        // synchronous loop that the worker-internal timer cannot interrupt.
        hardTimer = setTimeout(function () {
            if (settled) return;
            if (opts.onEvent) opts.onEvent({ type: "error", message: "Execution timed out after " + timeoutMs + "ms" });
            try { worker.terminate(); } catch {}
            finish();
        }, timeoutMs);
        worker.onmessage = function (ev) {
            var data = ev && ev.data;
            if (opts.onEvent) opts.onEvent(data || { type: "log", message: "" });
            if (data && (data.type === "done" || data.type === "error")) {
                finish();
            }
        };
        worker.onerror = function (ev) {
            if (opts.onEvent) opts.onEvent({ type: "error", message: (ev && ev.message) || "Worker error" });
            finish();
        };
    });
}
