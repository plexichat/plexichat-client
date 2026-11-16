#!/usr/bin/env node
/**
 * Cross-window postMessage must name the one origin allowed to receive it.
 *
 * `window.postMessage(payload, "*")` publishes whatever `payload` holds to
 * every frame on the page -- including a frame an attacker embedded -- so a
 * token, a session id or a decrypted message handed to postMessage is handed
 * to the origin that opened it. Omitting the target on a Window has the same
 * effect in browsers that accept it. Worker/MessagePort postMessage takes one
 * argument and is not a cross-origin boundary, so those calls are fine.
 *
 * This guard fails on any `postMessage(..., "*")` and on a Window-targeted
 * `postMessage` with no target origin. It is syntax-only, so it is cheap enough
 * for every push. Exits non-zero naming the file and line on a violation.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = "src/js";
const SKIP_DIRS = new Set(["node_modules", "dist", "test-results"]);
const EXT = /\.(?:js|mjs|cjs)$/;
const WINDOW_RECEIVERS = new Set([
  "window", "self.window", "top", "parent", "globalThis", "window.top",
  "window.parent", "window.opener", "frames", "document",
]);
const CALL = /(\b[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\.postMessage\s*\(/g;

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

/** Return the balanced argument list of a call whose '(' is at `open`. */
function argumentsOf(line, open) {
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
    if (ch === ")" && depth === 0) return line.slice(start, i);
    if (ch === ")" || ch === "]" || ch === "}") depth -= 1;
  }
  return null;
}

/** Split a call's arguments on top-level commas. */
function splitArgs(text) {
  const args = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") { i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") { quote = ch; continue; }
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    if (ch === ")" || ch === "]" || ch === "}") depth -= 1;
    if (ch === "," && depth === 0) {
      args.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = text.slice(start).trim();
  if (tail) args.push(tail);
  return args;
}

const failures = [];

for (const file of walk(ROOT)) {
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, index) => {
    if (isComment(line)) return;
    CALL.lastIndex = 0;
    for (const match of line.matchAll(CALL)) {
      const receiver = match[1];
      const args = splitArgs(argumentsOf(line, match.index + match[0].length - 1) ?? "");
      const target = args[1];
      if (target && /^(?:"\*"|'\*'|`\*`)$/.test(target)) {
        failures.push(`${file}:${index + 1} postMessage(..., "*") to any origin`);
      } else if (!target && WINDOW_RECEIVERS.has(receiver)) {
        failures.push(`${file}:${index + 1} ${receiver}.postMessage has no target origin`);
      }
    }
  });
}

if (failures.length > 0) {
  console.error(`Found ${failures.length} unbounded postMessage call(s):`);
  for (const failure of failures) console.error(`  ${failure}`);
  process.exit(1);
}

console.log("Every cross-window postMessage in src/js names its target origin.");
