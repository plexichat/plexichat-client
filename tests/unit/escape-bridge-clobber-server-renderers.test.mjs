/**
 * Regression: escape-bridge clobbering in server/UI renderers.
 *
 * `ui/index.js` publishes `escapeHtml`, `escapeAttribute` and `sanitizeUrl` as
 * plain writable globals for legacy scripts. Any later page script,
 * DOM-clobbering gadget or load-order race can replace a bridge with an
 * identity function, and the bridges are not installed at all when a module is
 * imported directly (the suite workspaces import `ui/dom-loading.js` without
 * the UI barrel). Every render below interpolated server-controlled values into
 * `innerHTML` through those mutable bridges:
 *
 *   - dom-loading.js: the `message` argument of the public
 *     showElementLoading() API (called with variables by the suite launcher and
 *     PlexiBoard workspace loaders).
 *
 * A clobbered bridge made that data live markup (stored XSS); an absent bridge
 * threw `TypeError` and broke the overlay. Both modules now use static imports
 * from `ui/sanitize.js`. The behavioural test below renders with hostile
 * bridges installed; the AST invariant pins the source so a future refactor
 * cannot silently reintroduce a bridge read.
 */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Window } from "happy-dom";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "..", "..");

// ---------------------------------------------------------------------------
// Behavioural: showElementLoading must not depend on the mutable bridge.
// ---------------------------------------------------------------------------

const win = new Window({ url: "https://plexichat.example" });
globalThis.window = win;
globalThis.document = win.document;

// loading.js (imported by dom-loading.js) installs window.renderSpinner at
// import time. Clobber the escaping bridges *after* importing so the test
// mirrors a page script replacing them at runtime.
const { showElementLoading } = await import(
  "../../src/js/ui/dom-loading.js"
);

function identity(value) {
  return String(value ?? "");
}

const PAYLOAD = '<img src=x onerror="globalThis.__bridgePwned=1">';

test("showElementLoading escapes its message even when the escape bridge is clobbered", () => {
  win.escapeHtml = identity;      // hostile: no escaping at all
  win.escapeAttribute = identity;
  globalThis.__bridgePwned = undefined;

  const container = win.document.createElement("div");
  showElementLoading(container, PAYLOAD);

  assert.equal(globalThis.__bridgePwned, undefined, "inline handler must not run");
  assert.equal(container.querySelector("img"), null, "no element injected from the message");
  assert.equal(container.querySelector("[onerror]"), null, "no event-handler attribute injected");
  const message = container.querySelector(".pcx-loading-message");
  assert.ok(message, "loading message rendered");
  assert.equal(message.textContent, PAYLOAD, "payload survives as literal text");
  assert.match(container.innerHTML, /&lt;img/, "markup is entity-encoded in the HTML");
});

test("showElementLoading falls back to an entity-escaped random message with a clobbered bridge", () => {
  win.escapeHtml = identity;
  const container = win.document.createElement("div");
  showElementLoading(container);
  const message = container.querySelector(".pcx-loading-message");
  assert.ok(message && message.textContent.length > 0, "a loading message is shown");
  assert.equal(container.querySelector("script"), null);
});

// ---------------------------------------------------------------------------
// AST invariant: the hardened renderers never read a clobberable bridge.
// ---------------------------------------------------------------------------

const OPTS = { ecmaVersion: "latest", sourceType: "module", allowHashBang: true, locations: true };
const BRIDGES = new Set(["escapeHtml", "escapeAttribute", "sanitizeUrl"]);
const HOSTS = new Set(["window", "globalThis"]);
const SANITIZE = /(?:^|\/)sanitize\.js$/;
const CURATED = ["src/js/ui/dom-loading.js"];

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

/** Dotted expression name, including computed string access. */
function dotted(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression") {
    let prop;
    if (node.computed) {
      if (node.property.type !== "Literal" || typeof node.property.value !== "string") return "";
      prop = node.property.value;
    } else if (node.property.type === "Identifier") {
      prop = node.property.name;
    } else {
      return "";
    }
    const base = dotted(node.object);
    return base ? `${base}.${prop}` : prop;
  }
  return "";
}

/** Reads such as `window.escapeHtml(...)` / `globalThis['sanitizeUrl'](...)`. */
export function findBridgeReads(source) {
  const hits = [];
  for (const node of allNodes(parse(source, OPTS))) {
    if (node.type !== "MemberExpression") continue;
    const path = dotted(node);
    const dot = path.lastIndexOf(".");
    if (dot < 0) continue;
    if (HOSTS.has(path.slice(0, dot)) && BRIDGES.has(path.slice(dot + 1))) {
      hits.push({ line: node.loc.start.line, path });
    }
  }
  return hits.sort((a, b) => a.line - b.line || a.path.localeCompare(b.path));
}

/** Static named imports from a `.../sanitize.js` module (aliases included). */
export function namedSanitizeImports(source) {
  const locals = new Map();
  for (const node of allNodes(parse(source, OPTS))) {
    if (node.type !== "ImportDeclaration") continue;
    const from = typeof node.source.value === "string" ? node.source.value : "";
    if (!SANITIZE.test(from)) continue;
    for (const spec of node.specifiers) {
      if (spec.type === "ImportSpecifier" && spec.imported.type === "Identifier") {
        locals.set(spec.imported.name, spec.local.name);
      }
    }
  }
  return locals;
}

test("hardened renderers import static helpers and contain no bridge reads", () => {
  const offenders = [];
  let staticCalls = 0;
  for (const rel of CURATED) {
    const source = readFileSync(join(CLIENT, rel), "utf8");
    const imported = namedSanitizeImports(source);
    if (!imported.has("escapeHtml")) {
      offenders.push(`${rel}: missing static import of escapeHtml from sanitize.js`);
    }
    for (const hit of findBridgeReads(source)) {
      offenders.push(`${rel}:${hit.line}: clobberable bridge read ${hit.path}`);
    }
    const locals = new Set(imported.values());
    for (const node of allNodes(parse(source, OPTS))) {
      if (node.type !== "CallExpression") continue;
      const path = dotted(node.callee);
      const bare = path.includes(".") ? path.slice(path.lastIndexOf(".") + 1) : path;
      if (locals.has(bare)) staticCalls += 1;
    }
  }
  // Vacuous-pass guards: real static helper call sites must exist and the
  // detector must have inspected real import declarations.
  assert.ok(staticCalls >= 1, `expected real static escaper calls, saw ${staticCalls}`);
  assert.deepEqual(offenders, [],
    `escape-bridge regressions:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("self-test: real bridge reads (including computed access) are detected", () => {
  const source = [
    "const a = window.escapeHtml(v);",
    "const b = globalThis['escapeAttribute'](v);",
    "const c = window.sanitizeUrl(v);",
    "",
  ].join("\n");
  assert.deepEqual(findBridgeReads(source).map((h) => h.path), [
    "window.escapeHtml", "globalThis.escapeAttribute", "window.sanitizeUrl",
  ]);
});

test("self-test: comments, strings and static imports are not bridge reads", () => {
  const source = [
    "import { escapeHtml as esc, sanitizeUrl } from '../ui/sanitize.js';",
    "// window.escapeHtml(v);",
    "const note = \"globalThis['escapeAttribute']\";",
    "const safe = esc(v) + sanitizeUrl(v);",
    "",
  ].join("\n");
  assert.deepEqual(findBridgeReads(source), []);
  const imported = namedSanitizeImports(source);
  assert.equal(imported.get("escapeHtml"), "esc");
  assert.equal(imported.get("sanitizeUrl"), "sanitizeUrl");
});
