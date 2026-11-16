#!/usr/bin/env node
/**
 * Every direct Web storage access must sit inside a try/catch.
 *
 * `localStorage` and `sessionStorage` throw on access when storage is refused
 * -- private browsing, a policy-blocked origin, a zero quota, an embedded
 * webview. The throw lands in whatever function happened to read the key, so
 * the damage is always a surface that half-initialised: an OAuth button that
 * redirects nowhere, a settings page whose later fields keep stale values, a
 * member list that stops enriching itself.
 *
 * `src/js/storage.js` carries the guarded helpers. Any access that reaches the
 * storage object directly is this check's business: it passes only inside a
 * `try` that actually has a `catch` (try/finally rethrows), or as the argument
 * of a `safeStorage*` helper that guards on the caller's behalf. Comments and
 * string literals are ignored, so documentation can still name the API.
 *
 * Exits non-zero naming the file, line and access.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = "src/js";
const SKIP_DIRS = new Set(["node_modules", "dist", "test-results"]);
const CODE = /\.(?:js|mjs|cjs)$/;
const ACCESS = /(?:\bwindow\s*\.\s*)?\b(?:local|session)Storage\b/g;
/** `safeStorageRemove(localStorage, ...)` guards on the caller's behalf. */
const SAFE_ARGUMENT = /\bsafeStorage[A-Za-z]*\s*\($/;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(join(dir, entry.name), out);
    } else if (CODE.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

/**
 * Blank out comments and string/template literal bodies, keeping every other
 * character and all line breaks in place so offsets still line up.
 * @param {string} source
 * @returns {string}
 */
function mask(source) {
  const out = source.split("");
  let i = 0;
  while (i < source.length) {
    const char = source[i];
    const next = source[i + 1];
    if (char === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") out[i++] = " ";
    } else if (char === "/" && next === "*") {
      out[i++] = " ";
      out[i++] = " ";
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] !== "\n") out[i] = " ";
        i++;
      }
      if (i < source.length) {
        out[i++] = " ";
        out[i++] = " ";
      }
    } else if (char === '"' || char === "'" || char === "`") {
      const quote = char;
      out[i++] = " ";
      while (i < source.length && source[i] !== quote) {
        if (source[i] === "\\") out[i++] = " ";
        if (i < source.length && source[i] !== "\n") out[i] = " ";
        i++;
      }
      if (i < source.length) out[i++] = " ";
    } else {
      i++;
    }
  }
  return out.join("");
}

/**
 * Ranges of a masked file covered by a `try {` block that has a `catch`.
 * @param {string} masked
 * @returns {Array<[number, number]>}
 */
function guardingRanges(masked) {
  const ranges = [];
  const open = [];
  for (let i = 0; i < masked.length; i++) {
    if (masked[i] === "{") {
      const before = masked.slice(Math.max(0, i - 40), i);
      open.push({ at: i, isTry: /(?:^|[^\w$.])try\s*$/.test(before) });
    } else if (masked[i] === "}") {
      const frame = open.pop();
      if (frame?.isTry && /^\s*catch\b/.test(masked.slice(i + 1))) {
        ranges.push([frame.at, i]);
      }
    }
  }
  return ranges;
}

const failures = [];
let accesses = 0;

for (const file of walk(ROOT)) {
  const source = readFileSync(file, "utf8");
  const masked = mask(source);
  const guards = guardingRanges(masked);
  const lineStarts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === "\n") lineStarts.push(i + 1);
  }
  const lineOf = (index) => {
    let line = 0;
    while (line + 1 < lineStarts.length && lineStarts[line + 1] <= index) line++;
    return line + 1;
  };

  for (const match of masked.matchAll(ACCESS)) {
    const at = match.index;
    // The call name is whatever sits just before the argument, however many
    // lines the call was wrapped across.
    if (SAFE_ARGUMENT.test(masked.slice(0, at).replace(/\s+$/, ""))) continue;
    accesses++;
    if (guards.some(([from, to]) => at > from && at < to)) continue;
    failures.push(`${file}:${lineOf(at)} ${match[0].replace(/\s+/g, "")}`);
  }
}

if (failures.length > 0) {
  console.error(
    `Found ${failures.length} unguarded Web storage access(es). ` +
      "Wrap each in try/catch or use the helpers in src/js/storage.js:",
  );
  for (const failure of failures) console.error(`  ${failure}`);
  process.exit(1);
}

console.log(`All ${accesses} direct Web storage access(es) are guarded.`);
