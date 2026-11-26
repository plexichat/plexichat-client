#!/usr/bin/env node
/**
 * Report JavaScript modules that have grown past a reviewable size.
 *
 * Usage:
 *   node scripts/check-large-files.mjs            # fail if any file >= 1000 lines
 *   node scripts/check-large-files.mjs --lines 500
 *   node scripts/check-large-files.mjs --report   # print only, always exit 0
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = "src/js";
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

const args = process.argv.slice(2);
const reportOnly = args.includes("--report");
const linesIndex = args.indexOf("--lines");
const threshold = linesIndex >= 0 ? Number(args[linesIndex + 1]) : 1000;

const rows = walk(ROOT)
  .map((file) => ({
    file,
    lines: readFileSync(file, "utf8").split("\n").length,
  }))
  .filter((row) => row.lines >= threshold)
  .sort((a, b) => b.lines - a.lines);

if (rows.length === 0) {
  console.log(`No JS module is over ${threshold} lines.`);
  process.exit(0);
}

console.log(`JS modules over ${threshold} lines:`);
for (const row of rows) console.log(`  ${String(row.lines).padStart(6)}  ${row.file}`);

if (!reportOnly) {
  console.error(`\n${rows.length} module(s) need splitting.`);
  process.exit(1);
}