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

import { BLOCKED_GLOBALS, buildGlobalLockdownSource } from './runtime.js';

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
 * Compute the brace-nesting depth at the start of each line (1-based line
 * numbers). Strings, template literals, and line/block comments are skipped so
 * braces inside them do not distort the depth. Used to give the debugger a
 * cheap, honest notion of "same / deeper / shallower scope" for step-over and
 * step-out.
 */
export function computeLineDepths(source) {
    const lines = String(source == null ? '' : source).split('\n');
    const depths = {};
    let depth = 0;
    let inLineComment;
    let inBlockComment = false;
    let inString = null;
    for (let i = 0; i < lines.length; i++) {
        depths[i + 1] = depth;
        inLineComment = false;
        const line = lines[i];
        for (let j = 0; j < line.length; j++) {
            const c = line[j];
            const nc = line[j + 1];
            if (inLineComment) break;
            if (inBlockComment) {
                if (c === '*' && nc === '/') { inBlockComment = false; j++; }
                continue;
            }
            if (inString) {
                if (c === '\\') { j++; continue; }
                if (c === inString) inString = null;
                continue;
            }
            if (c === '/' && nc === '/') { inLineComment = true; j++; continue; }
            if (c === '/' && nc === '*') { inBlockComment = true; j++; continue; }
            if (c === "'" || c === '"' || c === '`') { inString = c; continue; }
            if (c === '{') depth++;
            else if (c === '}') depth = Math.max(0, depth - 1);
        }
    }
    return depths;
}

/**
 * Instrument a source string with `__line(n, depth)` calls (depth = brace
 * nesting at the line start). Returns `{ instrumented, depths }`.
 */
export function insertTraceCallsWithDepth(source) {
    const lines = String(source == null ? '' : source).split('\n');
    const depths = computeLineDepths(source);
    const out = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();
        if (trimmed === '') {
            out.push(line);
            continue;
        }
        if (isContinuationLine(lines[i - 1], line)) {
            out.push(line);
            continue;
        }
        const indent = line.match(/^\s*/)[0];
        out.push(indent + '__line(' + (i + 1) + ', ' + depths[i + 1] + ');' + line.slice(indent.length));
    }
    return { instrumented: out.join('\n'), depths };
}

/**
 * Whether a step mode should pause at a line with the given depth.
 *
 * mode: 0 = run (pause only at breakpoints), 1 = step-into (pause at the next
 * line), 2 = step-over (pause at the next line at the same or shallower
 * depth), 3 = step-out (pause at the next line at a shallower depth).
 */
export function decidePause(mode, depth, stepDepth) {
    if (mode === 1) return true;
    if (mode === 2) return (depth == null || stepDepth == null) || depth <= stepDepth;
    if (mode === 3) return depth != null && stepDepth != null && depth < stepDepth;
    return false;
}

/**
 * Find the index of the `}` matching the `{` at `openIndex`, skipping strings
 * and comments. Returns -1 if unclosed.
 */
export function scanToMatchingBrace(source, openIndex) {
    const src = String(source == null ? '' : source);
    let depth = 0;
    let inString = null;
    let inLineComment = false;
    let inBlockComment = false;
    for (let i = openIndex; i < src.length; i++) {
        const c = src[i];
        const nc = src[i + 1];
        if (inLineComment) { if (c === '\n') inLineComment = false; continue; }
        if (inBlockComment) { if (c === '*' && nc === '/') { inBlockComment = false; i++; } continue; }
        if (inString) { if (c === '\\') { i++; continue; } if (c === inString) inString = null; continue; }
        if (c === '/' && nc === '/') { inLineComment = true; i++; continue; }
        if (c === '/' && nc === '*') { inBlockComment = true; i++; continue; }
        if (c === "'" || c === '"' || c === '`') { inString = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) return i; }
    }
    return -1;
}

/**
 * Locate named `function` declarations/expressions and the brace positions of
 * their bodies. Returns [{ name, openBrace, closeBrace }]. Used by the call-
 * stack instrumentation (arrow functions are intentionally omitted: they are
 * too ambiguous to wrap safely).
 */
export function findNamedFunctions(source) {
    const src = String(source == null ? '' : source);
    const re = /\bfunction\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/g;
    const found = [];
    let m;
    while ((m = re.exec(src)) !== null) {
        const openBrace = m.index + m[0].length - 1;
        const closeBrace = scanToMatchingBrace(src, openBrace);
        if (closeBrace !== -1) found.push({ name: m[1], openBrace, closeBrace });
    }
    return found;
}

/**
 * Instrument source for step-through debugging in a single line-preserving
 * pass so that `__line(n, depth)` breakpoints/stepping, `__enter/__leave` call
 * stack tracking, and `__var` locals tracking all reference the ORIGINAL line
 * numbers. Returns `{ instrumented, depths }`.
 */
export function instrumentForDebug(source) {
    const src = String(source == null ? '' : source);
    const lines = src.split('\n');
    const depths = computeLineDepths(src);

    // Map original offsets -> 0-based line indices.
    const lineStarts = [0];
    for (let i = 0; i < lines.length; i++) lineStarts.push(lineStarts[i] + lines[i].length + 1);
    function lineOf(offset) {
        let lo = 0, hi = lineStarts.length - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (lineStarts[mid] <= offset) lo = mid; else hi = mid - 1;
        }
        return lo;
    }

    // Injections keyed by 0-based line index, each an ordered list of { at, text }
    // where `at` is a character offset within that line (or null = end of line).
    const inject = {};
    function addInjection(lineIdx, at, text) {
        (inject[lineIdx] = inject[lineIdx] || []).push({ at, text });
    }

    const funcs = findNamedFunctions(src);
    for (const f of funcs) {
        const openLine = lineOf(f.openBrace);
        const closeLine = lineOf(f.closeBrace);
        addInjection(openLine, f.openBrace - lineStarts[openLine] + 1, ' __enter("' + f.name.replace(/"/g, '\\"') + '", ' + (openLine + 1) + ');');
        addInjection(closeLine, f.closeBrace - lineStarts[closeLine], '__leave(); ');
    }

    // Simple single-identifier declarations (skip destructuring / multi-decl).
    const declRe = /\b(var|let|const)\s+([A-Za-z_$][\w$]*)\s*(?:=\s*[^;\n]*)?/g;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        let m;
        declRe.lastIndex = 0;
        while ((m = declRe.exec(line)) !== null) {
            const name = m[2];
            // Skip destructuring / property / multi-var lines.
            const after = line.slice(m.index + m[0].length);
            if (/^\s*[{[]/.test(after)) continue;
            if (/[,\n]/.test(m[0])) continue;
            addInjection(i, null, ' __var("' + name + '", ' + name + ');');
        }
    }

    const out = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();
        let text = line;
        // Trace call at the start of each plausible statement line.
        if (trimmed !== '' && !isContinuationLine(lines[i - 1], line)) {
            const indent = line.match(/^\s*/)[0];
            text = indent + '__line(' + (i + 1) + ', ' + depths[i + 1] + ');' + line.slice(indent.length);
        }
        const extra = inject[i];
        if (extra && extra.length) {
            // Sort by insertion offset so mid-line inserts land correctly.
            extra.sort(function (a, b) { return (a.at == null ? 1e9 : a.at) - (b.at == null ? 1e9 : b.at); });
            let result = '';
            let pos = 0;
            for (const inj of extra) {
                const at = inj.at == null ? text.length : inj.at;
                if (at < pos) continue;
                result += text.slice(pos, at) + inj.text;
                pos = at;
            }
            result += text.slice(pos);
            text = result;
        }
        out.push(text);
    }
    return { instrumented: out.join('\n'), depths };
}

/**
 * Build the worker harness that runs an instrumented program with trace +
 * breakpoint/step pausing. Exported for tests (does not execute here).
 *
 * The instrumented source, breakpoints, and a SharedArrayBuffer-backed control
 * block are passed to the worker via `postMessage`. The control block is
 * [ pausedFlag, stepMode, stepDepth ]; the main thread owns it, so it can
 * Atomics.store/notify to resume a paused worker — the previous design created
 * the buffer inside the worker where the main thread could never reach it.
 *
 * @returns {string} a self-contained worker script (no arguments needed).
 */
export function buildDebugWorkerSource() {
    return [
        '"use strict";',
        // The instrumented program is compiled with `new Function`, which only
        // sees the worker's GLOBAL scope — so the __* helpers must live at the
        // top level, not inside the onmessage callback.
        'function __post(t, m) { try { self.postMessage({ type: t, message: m }); } catch (err) {} }',
        'function __postPaused(t, m, extra) {',
        '  try { self.postMessage(Object.assign({ type: t, message: m }, extra || {})); } catch (err) {}',
        '}',
        'var __bps = [];',
        'var __state = null;',
        'var __mode = 0;',
        'var __stepDepth = 0;',
        'var __stack = [];',
        'var __vars = {};',
        'function __enter(name, line) { __stack.push({ name: name, line: line }); }',
        'function __leave() { if (__stack.length) __stack.pop(); }',
        'function __var(name, value) { try { __vars[name] = value; } catch (err) {} }',
        'function __snapshotVars() {',
        '  var out = {};',
        '  for (var k in __vars) {',
        '    if (!Object.prototype.hasOwnProperty.call(__vars, k)) continue;',
        '    var v = __vars[k];',
        '    try {',
        '      if (v === undefined) out[k] = "undefined";',
        '      else if (v === null) out[k] = "null";',
        '      else if (typeof v === "string") out[k] = JSON.stringify(v);',
        '      else if (typeof v === "function") out[k] = "[Function]";',
        '      else if (typeof v === "object") out[k] = Object.prototype.toString.call(v);',
        '      else out[k] = String(v);',
        '    } catch (err) { out[k] = "[unprintable]"; }',
        '  }',
        '  return out;',
        '}',
        'function __decide(mode, depth, stepDepth) {',
        '  if (mode === 1) return true;',
        '  if (mode === 2) return depth == null || stepDepth == null || depth <= stepDepth;',
        '  if (mode === 3) return depth != null && stepDepth != null && depth < stepDepth;',
        '  return false;',
        '}',
        'function __pauseAt(n, depth) {',
        '  __postPaused("paused", String(n), { depth: depth, stack: __stack.slice(), vars: __snapshotVars() });',
        '  if (__state) {',
        '    try {',
        '      Atomics.store(__state, 0, 1);',
        '      Atomics.wait(__state, 0, 1);',
        '      __mode = Atomics.load(__state, 1);',
        '      __stepDepth = Atomics.load(__state, 2);',
        '    } catch (err) { __mode = 0; }',
        '  } else { __mode = 0; }',
        '}',
        'var __line = function (n, depth) {',
        '  __post("line", String(n));',
        '  var shouldPause = __mode === 0 ? __bps.indexOf(n) !== -1 : __decide(__mode, depth, __stepDepth);',
        '  if (shouldPause) { __mode = 0; __pauseAt(n, depth); }',
        '};',
        'var __console = {',
        '  log: function () { __post("log", Array.prototype.map.call(arguments, String).join(" ")); },',
        '  error: function () { __post("error", Array.prototype.map.call(arguments, String).join(" ")); },',
        '  warn: function () { __post("log", Array.prototype.map.call(arguments, String).join(" ")); },',
        '  info: function () { __post("log", Array.prototype.map.call(arguments, String).join(" ")); }',
        '};',
        // Same worker-sandbox hardening as the run path: the instrumented
        // program is compiled with `new Function`, which resolves names in the
        // worker's global scope, so parameter shadowing alone is bypassable.
        buildGlobalLockdownSource(BLOCKED_GLOBALS),
        'self.onmessage = function (e) {',
        '  var data = e.data || {};',
        '  __bps = Array.isArray(data.breakpoints) ? data.breakpoints.map(Number) : [];',
        '  __state = (data.sab && typeof Int32Array !== "undefined") ? new Int32Array(data.sab) : null;',
        '  __mode = 0; __stepDepth = 0; __stack = []; __vars = {};',
        '  try {',
        '    var __fn = new Function("console", "fetch", "XMLHttpRequest", "WebSocket", "self", String(data.instrumented || ""));',
        '    __fn(__console, undefined, undefined, undefined, undefined);',
        '    __post("done", "");',
        '  } catch (err) { __post("error", (err && err.message) || String(err)); __post("done", ""); }',
        '};',
    ].join('\n');
}

/**
 * Whether SharedArrayBuffer (required for pausing) is available in this
 * environment.
 */
export function supportsPausing() {
    return typeof SharedArrayBuffer !== 'undefined' && typeof Atomics !== 'undefined';
}
