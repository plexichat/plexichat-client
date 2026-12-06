#!/usr/bin/env node
/**
 * Report stray console.log calls in the client source.
 *
 * Debug logging is useful during development but noisy (and sometimes leaky)
 * in shipped code. This prints every occurrence; pass --strict to fail CI.
 *
 * Usage:
 *   node scripts/check-console-log.mjs
 *   node scripts/check-console-log.mjs --strict
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = "src/js";
const SKIP_DIRS = new Set(["node_modules", "dist"]);
const EXT = /\.(?:js|mjs|cjs)$/;
const strict = process.argv.includes("--strict");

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

const failures = [];
for (const file of walk(ROOT)) {
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
    if (/\bconsole\.log\s*\(/.test(line)) {
      failures.push(`${file}:${index + 1}`);
    }
  });
}

if (failures.length === 0) {
  console.log("No console.log calls found.");
  process.exit(0);
}

console.log(`${failures.length} console.log call(s):`);
for (const failure of failures) console.log(`  ${failure}`);

if (strict) {
  console.error("\nRemove or gate these before shipping.");
  process.exit(1);
}