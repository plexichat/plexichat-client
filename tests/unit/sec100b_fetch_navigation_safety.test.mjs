/**
 * SEC100B invariant: fetch / navigation sinks in the security area validate
 * their target through the url-safety helpers.
 *
 * Scope mirrors the focused navigation lint: `src/js/api/**`, `src/js/entry-*.js`
 * and `src/js/storage.js`. That area owns the gate (`src/js/api/url-safety.js`)
 * and every redirect / popup / network sink that consumes it. The central
 * module itself is the one sanctioned place that assigns `location.href` and
 * calls `window.open` after validation, so it is exempt here.
 *
 * Unlike a text scanner, this suite parses each file into an AST, so a call in
 * a comment, a string or a JSDoc tag is invisible to it. A small, conservative
 * file-wide dataflow pass recognises values produced by the helpers (including
 * local wrappers around them), so the common `const req = prepareFetch(url);
 * fetch(req.url)` pattern is accepted while `fetch(userUrl)` is not.
 */
/* global process */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const ROOT = "src/js";
const API_DIR = join(ROOT, "api");
const CENTRAL = join(API_DIR, "url-safety.js");
const STORAGE = join(ROOT, "storage.js");
const EXT = /\.(?:js|mjs|cjs)$/;
const PARSE_OPTIONS = {
  ecmaVersion: "latest",
  sourceType: "module",
  allowHashBang: true,
  locations: true,
};

/** Canonical helpers from src/js/api/url-safety.js. */
const CANONICAL_HELPERS = new Set([
  "prepareFetch",
  "resolveSafeFetchTarget",
  "navigateTo",
  "openSafeUrl",
  "resolveSafeNavigationTarget",
]);
const ANNOTATION = /lint-allow:\s*secure-navigation/;

/** Dotted name for an identifier-only / literal-member chain, else "". */
function dottedName(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression") {
    if (node.computed) {
      if (node.property.type !== "Literal" || typeof node.property.value !== "string") return "";
      const object = dottedName(node.object);
      return object ? `${object}.${node.property.value}` : "";
    }
    if (node.property.type !== "Identifier") return "";
    const object = dottedName(node.object);
    return object ? `${object}.${node.property.name}` : node.property.name;
  }
  return "";
}

function isLiteral(node) {
  if (!node) return false;
  if (node.type === "Literal") return true;
  return node.type === "TemplateLiteral" && node.expressions.length === 0;
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) walk(join(dir, entry.name), out);
    else if (EXT.test(entry.name)) out.push(join(dir, entry.name));
  }
  return out;
}

/** Files whose sinks must be gated (the central module is exempt). */
export function securityAreaFiles() {
  let files = [];
  if (existsSync(API_DIR)) files = walk(API_DIR);
  for (const entry of readdirSync(ROOT, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.startsWith("entry-") && EXT.test(entry.name)) {
      files.push(join(ROOT, entry.name));
    }
  }
  if (existsSync(STORAGE)) files.push(STORAGE);
  return [...new Set(files)].filter((file) => file !== CENTRAL);
}

/** All nodes of a tree in deterministic pre-order (arrays flattened). */
function allNodes(ast) {
  const out = [];
  const stack = [ast];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;
    out.push(node);
    for (const key of Object.keys(node)) {
      const value = node[key];
      if (Array.isArray(value)) stack.push(...value);
      else if (value && typeof value === "object") stack.push(value);
    }
  }
  return out;
}

/** Name of a call's callee as a plain string. */
function calleeName(node) {
  return dottedName(node.callee);
}

/**
 * Helpers accepted as target producers: the canonical set plus every local
 * function whose body calls one of them (e.g. `_credentialedFetchTarget`,
 * a wrapper around `prepareFetch`).
 */
function safeHelpers(ast) {
  const helpers = new Set(CANONICAL_HELPERS);
  for (const node of allNodes(ast)) {
    if (node.type !== "FunctionDeclaration" || !node.id) continue;
    for (const child of allNodes(node.body)) {
      if (child.type === "CallExpression" && CANONICAL_HELPERS.has(calleeName(child))) {
        helpers.add(node.id.name);
        break;
      }
    }
  }
  return helpers;
}

/** Variables assigned the result of a safe helper somewhere in the file. */
function validatedVariables(ast, helpers) {
  const names = new Set();
  for (const node of allNodes(ast)) {
    let init = null;
    let target = null;
    if (node.type === "VariableDeclarator" && node.id.type === "Identifier") {
      init = node.init;
      target = node.id.name;
    } else if (node.type === "AssignmentExpression" && node.left.type === "Identifier") {
      init = node.right;
      target = node.left.name;
    }
    if (init && init.type === "CallExpression" && helpers.has(calleeName(init))) {
      names.add(target);
    }
  }
  return names;
}

function isNavigationCall(name) {
  const bare = name.replace(/^(?:window|document)\./, "");
  if (!/\blocation\./.test(bare)) return false;
  return /\.(?:assign|replace)$/.test(bare);
}

function isOpenCall(name) {
  return name === "window.open" || name === "open";
}

function isLocationAssignment(name) {
  const bare = name.replace(/^(?:window|document)\./, "");
  return bare === "location.href" || bare === "location";
}

function approvedTarget(expr, helpers, validated) {
  if (isLiteral(expr)) return true;
  if (expr && expr.type === "CallExpression" && helpers.has(calleeName(expr))) return true;
  if (expr && expr.type === "MemberExpression" && !expr.computed
      && expr.property.type === "Identifier" && expr.property.name === "url"
      && expr.object.type === "Identifier" && validated.has(expr.object.name)) return true;
  if (expr && expr.type === "Identifier" && validated.has(expr.name)) return true;
  return false;
}

/**
 * Return every unvalidated fetch/navigation sink in `source` as {line, sink}.
 */
export function findUnguardedSinks(source) {
  const ast = parse(source, PARSE_OPTIONS);
  const helpers = safeHelpers(ast);
  const validated = validatedVariables(ast, helpers);
  const lines = source.split("\n");
  const violations = [];
  for (const node of allNodes(ast)) {
    let target = null;
    let sink = "";
    if (node.type === "CallExpression") {
      const name = calleeName(node);
      if (name === "fetch") {
        target = node.arguments[0];
        sink = "fetch";
      } else if (isNavigationCall(name) || isOpenCall(name)) {
        target = node.arguments[0];
        sink = name;
      }
    } else if (node.type === "AssignmentExpression") {
      const name = dottedName(node.left);
      if (isLocationAssignment(name)) {
        target = node.right;
        sink = name;
      }
    }
    if (!sink) continue;
    const line = node.loc.start.line;
    if (ANNOTATION.test(lines[line - 1] || "")) continue;
    if (!approvedTarget(target, helpers, validated)) {
      violations.push({ line, sink });
    }
  }
  return violations.sort((a, b) => a.line - b.line);
}

test("every fetch and navigation sink in the security area is gated", () => {
  const files = securityAreaFiles();
  assert.ok(files.length >= 10, `expected a broad security area, only saw ${files.length} files`);
  const offenders = [];
  for (const file of files) {
    let violations;
    try {
      violations = findUnguardedSinks(readFileSync(file, "utf8"));
    } catch (error) {
      offenders.push(`${file}: parse-error: ${error.message}`);
      continue;
    }
    for (const violation of violations) {
      offenders.push(`${file}:${violation.line} ${violation.sink}`);
    }
  }
  assert.deepEqual(offenders, [], `ungated sinks:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("synthetic violations: raw fetch and navigation targets are caught", () => {
  const source = [
    "export function go(userUrl) {",
    "  fetch(userUrl);",
    "  window.open(userUrl);",
    "  location.href = userUrl;",
    "  location.replace(userUrl);",
    "  return null;",
    "}",
    "",
  ].join("\n");
  const found = findUnguardedSinks(source);
  assert.deepEqual(found.map((v) => v.sink), ["fetch", "window.open", "location.href", "location.replace"]);
  assert.deepEqual(found.map((v) => v.line), [2, 3, 4, 5]);
});

test("validated producers, literals and annotated audited targets are accepted", () => {
  const source = [
    "export function ok(userUrl) {",
    "  const prepared = prepareFetch(userUrl);",
    "  fetch(prepared.url);",
    "  navigateTo(userUrl);",
    "  window.open('/help');",
    "  location.href = '/index.html';",
    "  location.href = auditedTarget; // lint-allow: secure-navigation",
    "}",
    "",
  ].join("\n");
  assert.deepEqual(findUnguardedSinks(source), []);
});

test("a local wrapper around a canonical helper is recognised as a producer", () => {
  const source = [
    "function _credentialedFetchTarget(u) { return prepareFetch(u); }",
    "export function go(u) {",
    "  const req = _credentialedFetchTarget(u);",
    "  fetch(req.url);",
    "}",
    "",
  ].join("\n");
  assert.deepEqual(findUnguardedSinks(source), []);
});

test("calls mentioned only in comments and strings are not sinks", () => {
  const source = [
    "// fetch(userUrl) and window.location.href = userUrl are dangerous",
    'const example = "location.replace(attackerUrl)";',
    "",
  ].join("\n");
  assert.deepEqual(findUnguardedSinks(source), []);
});
