#!/usr/bin/env node
/**
 * Every relative import must resolve to a file that exists.
 *
 * An off-by-one in a `../` chain parses, lints and reviews cleanly: eslint does
 * not resolve module paths, so the first failure is `vite build` -- or a runtime
 * one, for a specifier the bundle happens to tolerate. A storage helper import
 * added from src/js/modules/servers/parts/ and from
 * src/js/suite/apps/plexisum/workspace/ both shipped one directory short and
 * failed the bundle, which is exactly the class this check makes cheap.
 *
 * Only relative specifiers are resolved; packages and URLs are the bundler's
 * business. Exits non-zero naming the file, line and specifier.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";

const ROOTS = ["src/js"];
const SKIP_DIRS = new Set(["node_modules", "dist", "test-results"]);
const CODE = /\.(?:js|mjs|cjs)$/;
const CANDIDATES = ["", ".js", ".mjs", ".cjs", "/index.js", "/index.mjs"];
const FROM = /\bfrom\s*["']([^"']+)["']/g;
const BARE = /\bimport\s*["']([^"']+)["']/g;
const DYNAMIC = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(resolve(dir, entry.name), out);
    } else if (CODE.test(entry.name)) {
      out.push(resolve(dir, entry.name));
    }
  }
  return out;
}

function isComment(line) {
  const trimmed = line.trim();
  return trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*");
}

function resolves(from, specifier) {
  const clean = specifier.split("?")[0].split("#")[0];
  const base = resolve(dirname(from), clean);
  return CANDIDATES.some((suffix) => {
    const candidate = base + suffix;
    return existsSync(candidate) && statSync(candidate).isFile();
  });
}

const failures = [];

for (const root of ROOTS) {
  for (const file of walk(root)) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, index) => {
      if (isComment(line)) return;
      for (const pattern of [FROM, BARE, DYNAMIC]) {
        pattern.lastIndex = 0;
        for (const match of line.matchAll(pattern)) {
          const specifier = match[1];
          if (!specifier.startsWith(".")) continue;
          if (!resolves(file, specifier)) {
            failures.push(`${file}:${index + 1} ${specifier}`);
          }
        }
      }
    });
  }
}

if (failures.length > 0) {
  console.error(`Found ${failures.length} unresolved relative import(s):`);
  for (const failure of failures) console.error(`  ${failure}`);
  process.exit(1);
}

console.log("Every relative import in src/js resolves to a file.");
