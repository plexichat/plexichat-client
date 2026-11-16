#!/usr/bin/env node
/**
 * Navigation APIs that take a URL must be pointed at a literal.
 *
 * `window.open(url)`, `location.assign(url)` and `location.replace(url)` follow
 * whatever string they are handed. When that string comes from a response field
 * or a URL parameter, a crafted value redirects the user to a lookalike login
 * page (or, with window.open, a tab that keeps a handle on the opener). Those
 * calls are not covered by check-import-paths (module specifiers) or
 * check-unsafe-links (markup), so today nothing in CI notices one.
 *
 * Only the APIs whose first argument *is* the destination are checked:
 * window.open, location.assign/replace and a bare `location = ...`. Ordinary
 * `location.href = value` assignments are common and reviewable (and there are
 * dozens of legitimate computed ones in this tree), so they are out of scope.
 *
 * Exits non-zero naming file, line and the offending expression.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = "src/js";
const SKIP_DIRS = new Set(["node_modules", "dist", "test-results"]);
const EXT = /\.(?:js|mjs|cjs)$/;
const OPEN = /\bwindow\.open\s*\(/g;
const NAVIGATE = /\b(?:window\.|document\.)?location\.(?:assign|replace)\s*\(/g;
const ASSIGN = /(?<![\w.])(?:window\.|document\.)?location\s*=\s*/g;
const DECL = /\b(?:const|let|var|function)\s+$/;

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

/** Balanced first argument of a call whose '(' is at `open`. */
function firstArgument(line, open) {
  const start = line.indexOf("(", open) + 1;
  let depth = 0;
  let quote = null;
  for (let i = start; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (ch === "\\") { i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") { quote = ch; continue; }
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    // A top-level comma ends the first argument (window.open takes more).
    if (ch === "," && depth === 0) return line.slice(start, i).trim();
    if (ch === ")" && depth === 0) return line.slice(start, i).trim();
    if (ch === ")" || ch === "]" || ch === "}") depth -= 1;
  }
  return null;
}

function isLiteral(expr) {
  return /^(?:'[^'\\]*(?:\\.[^'\\]*)*'|"[^"\\]*(?:\\.[^"\\]*)*"|`[^`${}]*`)$/.test(expr ?? "");
}

const failures = [];

for (const file of walk(ROOT)) {
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, index) => {
    if (isComment(line)) return;
    for (const pattern of [OPEN, NAVIGATE]) {
      pattern.lastIndex = 0;
      for (const match of line.matchAll(pattern)) {
        const expr = firstArgument(line, match.index + match[0].length - 1);
        if (!isLiteral(expr)) {
          failures.push(`${file}:${index + 1} ${match[0].trim()} ${expr ?? "<unparsed>"}`);
        }
      }
    }
    ASSIGN.lastIndex = 0;
    for (const match of line.matchAll(ASSIGN)) {
      // `const location = ...` declares a local, it does not navigate.
      if (DECL.test(line.slice(0, match.index))) continue;
      const rest = line.slice(match.index + match[0].length).split(";")[0].trim();
      if (!isLiteral(rest)) {
        failures.push(`${file}:${index + 1} location = ${rest}`);
      }
    }
  });
}

if (failures.length > 0) {
  console.error(`Found ${failures.length} navigation target(s) that are not literals:`);
  for (const failure of failures) console.error(`  ${failure}`);
  console.error("Validate the URL against an allowlist before navigating, or use a literal.");
  process.exit(1);
}

console.log("Every navigation API in src/js is pointed at a literal URL.");
