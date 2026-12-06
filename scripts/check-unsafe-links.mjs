#!/usr/bin/env node
/**
 * Flag client patterns that are easy to introduce and expensive to review.
 *
 *   - `el.innerHTML +=` re-parses the whole element on every append; build a
 *     string and assign it once instead.
 *   - `target="_blank"` without `rel="noopener noreferrer"` lets the opened
 *     document reach back through `window.opener`.
 *
 * Exits non-zero when a violation is found so it can gate CI.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOTS = ["src/js"];
const SKIP_DIRS = new Set(["node_modules", "dist", "test-results"]);
const EXT = /\.(?:js|mjs|cjs)$/;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(join(dir, entry.name), out);
    } else if (EXT.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

function isComment(line) {
  const trimmed = line.trim();
  return trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*");
}

// `_blank` appears in hand-written markup and in JSX/template attributes.
// Every spelling below is equivalent at runtime, so the guard must see them
// all: target="_blank", target='_blank', target=`_blank`, target=_blank,
// TARGET="_BLANK" and target={"_blank"}. The backreference keeps the quote
// balanced; the lookahead stops `target="_blankish"` from being mistaken for
// the real thing.
const BLANK_TARGET = /\btarget\s*=\s*(?:\{\s*)?(["'`])?_blank\1(?![\w-])/i;
// The companion `rel` may use any of the same spellings, and is a
// space-separated token list, so accept any value holding a valid token.
const SAFE_REL = /\brel\s*=\s*(?:\{\s*)?(["'`])?[^"'`]*\b(?:noopener|noreferrer)\b[^"'`]*\1/i;

// The central validated navigation sink in src/js/api/url-safety.js defaults
// `target` to "_blank". Its protection is applied at runtime, not in markup:
// every call is routed through _withOpenerProtection(), which injects
// noopener/noreferrer into the window features, so a static `rel` attribute
// would be meaningless on a window.open() call. The sink's signature line
// carries an explicit `lint-allow: validated navigation sink` annotation;
// honor only that narrow, documented annotation here. Any other
// target="_blank" (including new code without the annotation) is still
// reported below.
const SINK_ALLOWANCE = /lint-allow:\s*validated navigation sink\b/;

const failures = [];

for (const root of ROOTS) {
  for (const file of walk(root)) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, index) => {
      if (isComment(line)) return;
      if (/\.innerHTML\s*\+=/.test(line)) {
        failures.push(`${file}:${index + 1} innerHTML += (build a string and assign once)`);
      }
      if (BLANK_TARGET.test(line) && !SINK_ALLOWANCE.test(line)) {
        // DOM property assignment usually sets .rel on the following line, so
        // check a small window instead of the single line.
        const window = lines.slice(Math.max(0, index - 2), index + 3).join("\n");
        if (!SAFE_REL.test(window)) {
          failures.push(`${file}:${index + 1} target="_blank" without rel="noopener noreferrer"`);
        }
      }
    });
  }
}

if (failures.length > 0) {
  console.error(`Found ${failures.length} risky pattern(s):`);
  for (const failure of failures) console.error(`  ${failure}`);
  process.exit(1);
}

console.log("No risky innerHTML/target=_blank patterns found.");
