/**
 * SEC100 invariant: every navigation / open sink uses a validated target.
 *
 * ``window.open(url)``, ``location.assign/replace(url)``, ``location.href = url``
 * and ``location = url`` follow whatever string they are handed. When that
 * string comes from a response field or a URL parameter, a crafted value
 * redirects the user to a lookalike login page (or opens a tab that keeps a
 * handle on ``window.opener``). The client funnels these through the helpers in
 * ``src/js/api/url-safety.js`` (``navigateTo``, ``openSafeUrl``,
 * ``resolveSafeNavigationTarget``, ...), which reject non-http(s) schemes,
 * protocol-relative URLs, credentials-in-URL and cross-origin targets.
 *
 * This suite re-implements the invariant independently of the regex lint in
 * ``scripts/check-secure-navigation.mjs`` using acorn's AST, so it is immune to
 * comment/string false positives and cannot be silently weakened together with
 * that script. It is scoped to the security area the lint owns: ``src/js/api/**``,
 * ``src/js/entry-*.js`` and ``src/js/storage.js``, with the central validated
 * module exempt (it is the one sanctioned place that owns the raw sinks).
 *
 * The detector is exported and exercised against fixtures so it cannot drift
 * into an always-passing stub.
 */
/* global process */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "..", "..");
const API_DIR = join(CLIENT, "src/js/api");
const ENTRY_DIR = join(CLIENT, "src/js");
const CENTRAL_MODULE = join(CLIENT, "src/js/api/url-safety.js");
const CODE = /\.(?:js|mjs|cjs)$/;
const PARSE_OPTIONS = {
  ecmaVersion: "latest",
  sourceType: "module",
  allowHashBang: true,
  locations: true,
};

/** Helpers that validate a target before it reaches a browser sink. */
const SAFE_HELPERS = new Set([
  "navigateTo",
  "openSafeUrl",
  "resolveSafeNavigationTarget",
  "resolveSafeFetchTarget",
  "prepareFetch",
  "isSafeSameOriginUrl",
  "isSafeSessionBlobUrl",
]);
const ANNOTATION = /lint-allow:\s*secure-navigation/;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (CODE.test(entry.name)) out.push(path);
  }
  return out;
}

function files() {
  let out = [];
  try {
    out = walk(API_DIR);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  for (const entry of readdirSync(ENTRY_DIR, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.startsWith("entry-") && CODE.test(entry.name)) {
      out.push(join(ENTRY_DIR, entry.name));
    }
  }
  const storage = join(ENTRY_DIR, "storage.js");
  if (existsSync(storage)) out.push(storage);
  return [...new Set(out)].filter((file) => file !== CENTRAL_MODULE && existsSync(file));
}

function dottedName(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression" && !node.computed
      && node.property.type === "Identifier") {
    const object = dottedName(node.object);
    return object ? `${object}.${node.property.name}` : node.property.name;
  }
  return "";
}

function bareName(node) {
  const name = dottedName(node);
  return name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : name;
}

/** Statically known targets: literals and template literals with no expressions. */
function isLiteral(node) {
  if (!node) return false;
  if (node.type === "Literal") return true;
  return node.type === "TemplateLiteral" && node.expressions.length === 0;
}

/** A target is safe when it is a literal or a validated-helper result. */
function isSafeTarget(node) {
  if (isLiteral(node)) return true;
  if (node && node.type === "CallExpression" && SAFE_HELPERS.has(bareName(node.callee))) return true;
  return false;
}

/**
 * Pure detector. Returns every raw navigation/open target in `source` as
 * `{line, sink}`, sorted by line. The annotation on the offending line opts an
 * audited dynamic target out, matching the existing lint's escape hatch.
 */
export function findNavigationViolations(source) {
  const ast = parse(source, PARSE_OPTIONS);
  const lines = source.split("\n");
  const violations = [];
  const stack = [ast];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;

    // window.open(target), location.assign(target), location.replace(target).
    if (node.type === "CallExpression") {
      const name = dottedName(node.callee);
      const bare = bareName(node.callee);
      const object = dottedName(node.callee.object);
      const isOpen = bare === "open" && object === "window";
      const isNavigate = (bare === "assign" || bare === "replace") && /location$/.test(object);
      if (isOpen || isNavigate) {
        const target = node.arguments[0];
        const line = lines[node.loc.start.line - 1] || "";
        if (!isSafeTarget(target) && !ANNOTATION.test(line)) {
          violations.push({ line: node.loc.start.line, sink: name });
        }
      }
    }

    // location.href = target, location = target.
    if (node.type === "AssignmentExpression"
        && node.left.type === "MemberExpression"
        && !node.left.computed
        && node.left.property.type === "Identifier") {
      const prop = node.left.property.name;
      const object = dottedName(node.left.object);
      const isHref = prop === "href" && /location$/.test(object);
      const isLocation = prop === "location" && (object === "" || object === "window" || object === "document");
      if (isHref || isLocation) {
        const line = lines[node.loc.start.line - 1] || "";
        if (!isSafeTarget(node.right) && !ANNOTATION.test(line)) {
          violations.push({ line: node.loc.start.line, sink: dottedName(node.left) });
        }
      }
    }

    for (const key of Object.keys(node)) {
      const value = node[key];
      if (Array.isArray(value)) stack.push(...value);
      else if (value && typeof value === "object") stack.push(value);
    }
  }
  return violations.sort((a, b) => a.line - b.line);
}

test("every navigation/open sink in the security area uses a validated target", () => {
  const targets = files();
  assert.ok(targets.length >= 40, `expected a broad scan, only saw ${targets.length} files`);
  const offenders = [];
  for (const file of targets) {
    let violations;
    try {
      violations = findNavigationViolations(readFileSync(file, "utf8"));
    } catch (error) {
      offenders.push({ file, line: 0, sink: `parse-error: ${error.message}` });
      continue;
    }
    for (const violation of violations) offenders.push({ file, ...violation });
  }
  assert.deepEqual(offenders, [], `raw navigation targets:\n${offenders
    .map((o) => `  ${o.file}:${o.line} ${o.sink}`)
    .join("\n")}`);
});

test("the detector flags every raw navigation sink", () => {
  const source = [
    "window.open(url);",
    "location.href = target;",
    "location.assign(next);",
    "document.location.replace(other);",
    "window.location = untrusted;",
    "",
  ].join("\n");
  assert.deepEqual(findNavigationViolations(source).map((v) => v.line), [1, 2, 3, 4, 5]);
});

test("literals, validated helpers and annotations are accepted", () => {
  const source = [
    "window.open('/help');",
    "window.location.href = '/index.html';",
    "location.assign('/app.html');",
    "navigateTo(target);",
    "openSafeUrl(target);",
    "location.href = resolveSafeNavigationTarget(target, '/');",
    "location.href = serverTarget; // lint-allow: secure-navigation",
    "",
  ].join("\n");
  assert.deepEqual(findNavigationViolations(source), []);
});

test("comments and string literals do not create false positives", () => {
  const source = [
    "// window.open(url) and location.href = url are dangerous.",
    'const example = "location.href = attackerUrl";',
    "",
  ].join("\n");
  assert.deepEqual(findNavigationViolations(source), []);
});
