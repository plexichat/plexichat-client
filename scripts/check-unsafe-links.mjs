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

const failures = [];

for (const root of ROOTS) {
  for (const file of walk(root)) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, index) => {
      if (isComment(line)) return;
      if (/\.innerHTML\s*\+=/.test(line)) {
        failures.push(`${file}:${index + 1} innerHTML += (build a string and assign once)`);
      }
      if (/target\s*=\s*["']_blank["']/.test(line)) {
        // DOM property assignment usually sets .rel on the following line, so
        // check a small window instead of the single line.
        const window = lines.slice(Math.max(0, index - 2), index + 3).join("\n");
        if (!/rel\s*=\s*["'][^"']*(noopener|noreferrer)/.test(window)) {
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