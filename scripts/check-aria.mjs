#!/usr/bin/env node
/**
 * Report icon-only buttons that have neither an aria-label nor visible text.
 *
 * Icon-only controls are common in this client; without an accessible name a
 * screen reader announces "button" with no purpose. This is a report (exit 0);
 * pass --strict to fail CI.
 *
 * Usage:
 *   node scripts/check-aria.mjs
 *   node scripts/check-aria.mjs --strict
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOTS = ["src/js"];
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
for (const file of walk(ROOTS[0])) {
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
    if (!/<button[^>]*class="[^"]*icon-btn[^"]*"[^>]*>/.test(line)) return;
    if (/aria-label/.test(line)) return;
    // A title is a weak fallback but still gives assistive tech a name.
    if (/title=/.test(line)) return;
    failures.push(`${file}:${index + 1}`);
  });
}

if (failures.length === 0) {
  console.log("No unlabelled icon-only buttons found.");
  process.exit(0);
}

console.log(`${failures.length} icon-only button(s) without aria-label/title:`);
for (const failure of failures) console.log(`  ${failure}`);

if (strict) {
  console.error("\nAdd aria-label to each control.");
  process.exit(1);
}