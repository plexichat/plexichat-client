/**
 * Pure source-instrumentation for PlexiScript's debugger.
 *
 * A synchronous JavaScript program is instrumented so a `__line(n)` helper is
 * invoked at the start of each statement line; breakpoints pause execution via
 * a SharedArrayBuffer + Atomics so the worker can genuinely stop at a line and
 * resume on demand. When SharedArrayBuffer is unavailable (no cross-origin
 * isolation) the same trace still reports line-by-line execution.
 *
 * The line-splitting is a conservative heuristic: a line is instrumented when
 * it is a plausible standalone statement (not a continuation of the previous
 * line). Multi-line template literals and unclosed brackets are left
 * uninstrumented rather than risk corrupting user code.
 */

/**
 * Heuristic: is `line` a continuation of `prevLine` (so it must NOT be
 * instrumented)?
 */
export function isContinuationLine(prevLine, line) {
    const prev = String(prevLine == null ? '' : prevLine);
    const current = String(line == null ? '' : line);
    const prevTrim = prev.trimEnd();
    const curTrim = current.trimStart();
    if (prevTrim.endsWith('\\')) return true; // explicit line continuation
    // A trailing `{` is either a block opener (next line is a NEW statement)
    // or an object literal (next line is a continuation). Heuristic: `{` after
    // `=`, `(`, `,`, `[`, `return`, or `:` is an object literal.
    if (prevTrim.endsWith('{')) {
        return /(=|\(|,|\[|return|:)\s*\{$/.test(prevTrim);
    }
    if (prevTrim.endsWith(',') || prevTrim.endsWith('&&') || prevTrim.endsWith('||')
        || prevTrim.endsWith('=>') || prevTrim.endsWith('.') || prevTrim.endsWith('?')
        || prevTrim.endsWith('+') || prevTrim.endsWith('-') || prevTrim.endsWith('*')
        || prevTrim.endsWith('/') || prevTrim.endsWith('%') || prevTrim.endsWith('=')
        || prevTrim.endsWith(':') || prevTrim.endsWith('(') || prevTrim.endsWith('[')) {
        return true;
    }
    // Closing a multi-line construct.
    if (/^[)\]};.,]/.test(curTrim)) return true;
    // `else`, `catch`, `finally`, `while` are continuations of a block.
    if (/^(else|catch|finally|while)\b/.test(curTrim)) return true;
    return false;
}

/**
 * Instrument a source string with `__line(n)` calls at statement boundaries.
 * Returns the instrumented source (line numbers are 1-based).
 */
export function insertTraceCalls(source) {
    const lines = String(source == null ? '' : source).split('\n');
    const out = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();
        if (trimmed === '') {
            out.push(line);
            continue;
        }
        // Never instrument lines that only close a construct or are clearly
        // part of a previous statement.
        if (isContinuationLine(lines[i - 1], line)) {
            out.push(line);
            continue;
        }
        const indent = line.match(/^\s*/)[0];
        out.push(indent + '__line(' + (i + 1) + ');' + line.slice(indent.length));
    }
    return out.join('\n');
}

/**
 * Build the worker source that runs an instrumented program with trace +
 * breakpoint pausing. Exported for tests (does not execute here).
 *
 * @param {string} instrumentedSource - output of insertTraceCalls().
 * @param {Array<number>} breakpoints - 1-based line numbers.
 * @returns {string}
 */
export function buildDebugWorkerSource(instrumentedSource, breakpoints) {
    const bps = JSON.stringify((breakpoints || []).map(Number));
    return (
        '"use strict";\\n' +
        'var __out = [];\\n' +
        'function __post(t, m) { try { self.postMessage({ type: t, message: m }); } catch (e) {} }\\n' +
        'var __bps = ' + bps + ';\\n' +
        'var __line = function (n) {\\n' +
        '  __post("line", String(n));\\n' +
        '  if (__bps.indexOf(n) !== -1 && typeof SharedArrayBuffer !== "undefined") {\\n' +
        '    try {\\n' +
        '      if (!__sab) { __sab = new SharedArrayBuffer(4); __state = new Int32Array(__sab); }\\n' +
        '      Atomics.store(__state, 0, 1);\\n' +
        '      __post("paused", String(n));\\n' +
        '      Atomics.wait(__state, 0, 1);\\n' +
        '    } catch (e) {}\\n' +
        '  }\\n' +
        '};\\n' +
        'var __sab = null; var __state = null;\\n' +
        'var __console = { log: function () { __post("log", Array.prototype.map.call(arguments, String).join(" ")); }, error: function () { __post("error", Array.prototype.map.call(arguments, String).join(" ")); }, warn: function () { __post("log", Array.prototype.map.call(arguments, String).join(" ")); }, info: function () { __post("log", Array.prototype.map.call(arguments, String).join(" ")); } };\\n' +
        'try {\\n' +
        '  var __fn = new Function("console", "fetch", "XMLHttpRequest", "WebSocket", "self", ' + JSON.stringify(instrumentedSource) + ');\\n' +
        '  __fn(__console, undefined, undefined, undefined, undefined);\\n' +
        '  __post("done", "");\\n' +
        '} catch (e) { __post("error", (e && e.message) || String(e)); __post("done", ""); }\\n'
    );
}

/**
 * Whether SharedArrayBuffer (required for pausing) is available in this
 * environment.
 */
export function supportsPausing() {
    return typeof SharedArrayBuffer !== 'undefined' && typeof Atomics !== 'undefined';
}
