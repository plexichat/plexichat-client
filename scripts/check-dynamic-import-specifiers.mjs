#!/usr/bin/env node
/**
 * Dynamic `import()` must name its module statically.
 *
 * A literal specifier is resolved at build time: vite rewrites it, emits the
 * chunk and fails the build when the file is gone (check-import-paths.mjs also
 * catches the latter before the build). A computed one -- `import(path)`,
 * ``import(`./locales/${lang}.js`)``, `import("./" + name)` -- is invisible to
 * the bundler. It ships as a runtime fetch that 404s in production, or, worse,
 * pulls a module from a path an attacker influenced. None of the existing
 * lints see it: check-import-paths.mjs only resolves quoted specifiers.
 *
 * This guard fails on any `import()` whose first argument is not a string
 * literal. It is deliberately syntax-only and cheap: no module is loaded, no
 * file is opened, so it can run on every push in the lint job.
 *
 * Exits non-zero naming the file, line and expression on a violation.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = "src/js";
const SKIP_DIRS = new Set(["node_modules", "dist", "test-results"]);
const EXT = /\.(?:js|mjs|cjs)$/;
const IMPORT_CALL = /\bimport\s*\(/g;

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

/** Read the first argument of an `import(` call starting at `open`. */
function firstArgument(line, open) {
  let i = line.indexOf("(", open) + 1;
  let depth = 0;
  let quote = null;
  for (; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (ch === "\\") { i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") { quote = ch; continue; }
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    if (ch === ")" && depth === 0) return line.slice(line.indexOf("(", open) + 1, i).trim();
    if (ch === ")" || ch === "]" || ch === "}") depth -= 1;
  }
  return null;
}

/** True only for a plain quoted string with no interpolation or concat. */
function isStaticSpecifier(expr) {
  if (!expr) return false;
  // Strip a leading /* chunkName */ comment that bundlers allow.
  const clean = expr.replace(/^\/\*[\s\S]*?\*\/\s*/, "").trim();
  // A template literal is static only when it has no ${...} interpolation.
  return /^(?:'[^'\\]*(?:\\.[^'\\]*)*'|"[^"\\]*(?:\\.[^"\\]*)*"|`[^`${}]*`)$/.test(clean);
}

const failures = [];

for (const file of walk(ROOT)) {
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, index) => {
    if (isComment(line)) return;
    IMPORT_CALL.lastIndex = 0;
    for (const match of line.matchAll(IMPORT_CALL)) {
      const expr = firstArgument(line, match.index);
      if (expr !== null && !isStaticSpecifier(expr)) {
        failures.push(`${file}:${index + 1} import(${expr})`);
      }
    }
  });
}

if (failures.length > 0) {
  console.error(`Found ${failures.length} dynamic import(s) with a non-literal specifier:`);
  for (const failure of failures) console.error(`  ${failure}`);
  console.error("Use a string literal so vite can resolve the chunk at build time.");
  process.exit(1);
}

console.log("Every dynamic import() in src/js names its module statically.");
