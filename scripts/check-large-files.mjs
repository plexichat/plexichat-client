#!/usr/bin/env node
/**
 * Report JavaScript modules that have grown past a reviewable size.
 *
 * Usage:
 *   node scripts/check-large-files.mjs            # fail on any new file >= 1000 lines
 *   node scripts/check-large-files.mjs --lines 500
 *   node scripts/check-large-files.mjs --report   # print only, always exit 0
 *   node scripts/check-large-files.mjs --root /path/to/repo --baseline /path/to/baseline.json
 *
 * A reviewed baseline in scripts/large-files-baseline.json records the modules
 * that were already oversized when the gate was introduced. Each entry counts
 * lines at review time and is marked "pre-existing, tracked for splitting".
 * The baseline is deliberately narrow: it exempts a listed file only while
 * the file stays at or below its recorded count, and it is ignored for custom
 * --lines thresholds. A new offender, or any growth past a recorded count,
 * still fails the gate.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(HERE, "..");
const DEFAULT_BASELINE = join(HERE, "large-files-baseline.json");
const DEFAULT_THRESHOLD = 1000;
const ROOT_NAME = "src/js";
const SKIP_DIRS = new Set(["node_modules", "dist", "test-results"]);
const EXT = /\.(?:js|mjs|cjs)$/;

function option(args, name) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : null;
}

function walk(dir, root, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(join(dir, entry.name), root, out);
    } else if (EXT.test(entry.name)) {
      out.push(relative(root, join(dir, entry.name)));
    }
  }
  return out;
}

/** @param {string} file @returns {Map<string, {lines: number, status: string}>} */
function loadBaseline(file) {
  const data = JSON.parse(readFileSync(file, "utf8"));
  if (!data || data.version !== "1.0" || data.threshold !== DEFAULT_THRESHOLD
      || !data.files || typeof data.files !== "object" || Array.isArray(data.files)) {
    throw new Error(`${file}: expected version "1.0", threshold ${DEFAULT_THRESHOLD} and a files object`);
  }
  const entries = new Map();
  for (const [path, entry] of Object.entries(data.files)) {
    if (!entry || !Number.isInteger(entry.lines) || entry.lines < DEFAULT_THRESHOLD
        || typeof entry.status !== "string" || entry.status.length === 0) {
      throw new Error(`${file}: ${path} needs integer lines >= ${DEFAULT_THRESHOLD} and a status marker`);
    }
    entries.set(path, entry);
  }
  return entries;
}

const args = process.argv.slice(2);
const reportOnly = args.includes("--report");
const root = resolve(option(args, "--root") ?? DEFAULT_ROOT);
const baselinePath = option(args, "--baseline") ? resolve(option(args, "--baseline")) : DEFAULT_BASELINE;
const linesIndex = args.indexOf("--lines");
const threshold = linesIndex >= 0 ? Number(args[linesIndex + 1]) : DEFAULT_THRESHOLD;
if (!Number.isInteger(threshold) || threshold < 1) {
  console.error("--lines must be a positive integer");
  process.exit(1);
}

// The recorded counts apply to the shipped 1000-line gate only; an explicit
// --lines audit must see every file, including baselined ones.
const useBaseline = threshold === DEFAULT_THRESHOLD;
if (useBaseline && !existsSync(baselinePath)) {
  console.error(`Size baseline is missing: ${baselinePath}`);
  process.exit(1);
}
const baseline = useBaseline ? loadBaseline(baselinePath) : new Map();

const rows = walk(join(root, ROOT_NAME), root)
  .map((file) => ({
    file,
    lines: readFileSync(join(root, file), "utf8").split("\n").length,
  }))
  .filter((row) => row.lines >= threshold)
  .sort((a, b) => b.lines - a.lines);

const onBaseline = [];
const newOffenders = [];
const grown = [];
for (const row of rows) {
  const entry = baseline.get(row.file);
  if (!entry) newOffenders.push(row);
  else if (row.lines > entry.lines) grown.push({ ...row, recorded: entry.lines });
  else onBaseline.push(row);
}
const stale = [...baseline.keys()].filter((file) => !rows.some((row) => row.file === file));

console.log(`JS modules over ${threshold} lines:`);
for (const row of rows) {
  const entry = baseline.get(row.file);
  const marker = !entry ? "  [new]"
    : row.lines > entry.lines ? `  [BASELINE EXCEEDED: recorded ${entry.lines}]`
      : `  [baselined: ${entry.status}]`;
  console.log(`  ${String(row.lines).padStart(6)}  ${row.file}${marker}`);
}
if (stale.length > 0) {
  console.log(`Baseline entries no longer over ${threshold} lines (safe to remove):`);
  for (const file of stale) console.log(`  ${file}`);
}

if (reportOnly) process.exit(0);
if (newOffenders.length === 0 && grown.length === 0) {
  console.log(`No new JS module over ${threshold} lines (${onBaseline.length} baselined, pre-existing, tracked for splitting).`);
  process.exit(0);
}

console.error(`\n${newOffenders.length + grown.length} module(s) need splitting:`);
for (const row of newOffenders) console.error(`  ${row.file}: ${row.lines} lines, not in the baseline`);
for (const row of grown) console.error(`  ${row.file}: grew to ${row.lines} lines from the recorded ${row.recorded}`);
process.exit(1);
