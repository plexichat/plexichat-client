/**
 * SEC400 invariant (escape bridge): the curated modules that were hardened
 * against escape-bridge clobbering must use the *static* escapers from
 * `ui/sanitize.js`, never the mutable `window.escapeHtml` /
 * `window.escapeAttribute` globals.
 *
 * `ui/index.js` installs `window.escapeHtml`, `window.escapeAttribute` and
 * `window.sanitizeUrl` as plain writable globals for legacy scripts. Any page
 * script, DOM clobbering gadget or load-order race can replace those bridges
 * with identity functions, which turns every `innerHTML` template that reads
 * them into a stored-XSS sink. The fix (commits 11ea7581 / 9ecb920c) moved the
 * flagged renderers onto direct, statically imported helpers so a clobbered
 * global cannot affect them.
 *
 * This is an AST check (acorn). A mention of `window.escapeHtml` in a comment
 * or string literal never becomes a MemberExpression node, so the many
 * explanatory comments in these modules are invisible to the detector. The
 * detector is exported and driven against fixtures so it can never silently
 * drift into an always-passing stub.
 */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "..", "..");

/** Modules explicitly hardened against escape-bridge clobbering. */
const CURATED = [
  "src/js/features/bookmarks.js",
  "src/js/features/thread.js",
  "src/js/ui/markdown.js",
  "src/js/ui/pickers.js",
];

const OPTS = {
  ecmaVersion: "latest",
  sourceType: "module",
  allowHashBang: true,
  locations: true,
};
const BRIDGE_PROPS = new Set(["escapeHtml", "escapeAttribute"]);
const BRIDGE_HOSTS = new Set(["window", "globalThis"]);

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

function dotted(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "ThisExpression") return "this";
  if (node.type === "MemberExpression" && node.property.type === "Identifier"
      && !node.computed) {
    const base = dotted(node.object);
    return base ? `${base}.${node.property.name}` : node.property.name;
  }
  if (node.type === "MemberExpression" && node.computed
      && node.property.type === "Literal"
      && typeof node.property.value === "string") {
    const base = dotted(node.object);
    return base ? `${base}.${node.property.value}` : node.property.value;
  }
  return "";
}

/**
 * Every read of a mutable escape bridge (`window.escapeHtml`,
 * `globalThis.escapeAttribute`, `window['escapeHtml']`, ...) as
 * `{ line, name }`, ordered by line. Comments and string literals are not
 * expression nodes and therefore never appear here.
 */
export function findBridgeReads(source) {
  const ast = parse(source, OPTS);
  const hits = [];
  for (const node of allNodes(ast)) {
    if (node.type !== "MemberExpression") continue;
    const name = dotted(node);
    const dot = name.lastIndexOf(".");
    if (dot < 0) continue;
    const host = name.slice(0, dot);
    const prop = name.slice(dot + 1);
    if (BRIDGE_HOSTS.has(host) && BRIDGE_PROPS.has(prop)) {
      hits.push({ line: node.loc.start.line, name });
    }
  }
  return hits.sort((a, b) => a.line - b.line || a.name.localeCompare(b.name));
}

/**
 * Names imported from a `.../sanitize.js` module in `source`. Only static
 * `import` declarations count; a dynamic `import()` or a local variable with
 * the same name does not.
 */
export function staticSanitizeImports(source) {
  const ast = parse(source, OPTS);
  const names = new Set();
  for (const node of allNodes(ast)) {
    if (node.type !== "ImportDeclaration") continue;
    const from = typeof node.source.value === "string" ? node.source.value : "";
    if (!/(?:^|\/)sanitize\.js$/.test(from)) continue;
    for (const spec of node.specifiers) {
      if (spec.type === "ImportSpecifier" && spec.imported.type === "Identifier") {
        names.add(spec.imported.name);
      }
    }
  }
  return names;
}

/** Number of call sites using the (statically imported) escaper names. */
function escaperCallCount(source) {
  const ast = parse(source, OPTS);
  let count = 0;
  for (const node of allNodes(ast)) {
    if (node.type !== "CallExpression") continue;
    const name = dotted(node.callee);
    const bare = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : name;
    if (BRIDGE_PROPS.has(bare)) count += 1;
  }
  return count;
}

test("curated escape-bridge modules import the static escapers and never read the mutable bridge", () => {
  const offenders = [];
  let calls = 0;
  for (const rel of CURATED) {
    let source;
    try {
      source = readFileSync(join(CLIENT, rel), "utf8");
    } catch (error) {
      offenders.push(`${rel}: read-error: ${error.message}`);
      continue;
    }
    const imported = staticSanitizeImports(source);
    for (const name of BRIDGE_PROPS) {
      if (!imported.has(name)) {
        offenders.push(`${rel}: missing static import of ${name} from ui/sanitize.js`);
      }
    }
    for (const hit of findBridgeReads(source)) {
      offenders.push(`${rel}:${hit.line} mutable bridge read ${hit.name}`);
    }
    calls += escaperCallCount(source);
  }
  // Vacuous-pass guards: the modules must exist, really call the static
  // escapers, and the bridge detector must have had import declarations to
  // inspect.
  assert.ok(calls >= 20, `expected many static escaper calls, saw ${calls}`);
  assert.deepEqual(offenders, [],
    `escape-bridge regressions:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("self-test: window/globalThis bridge reads are caught", () => {
  const source = [
    "export function render(v) {",
    "  const a = window.escapeHtml(v);",
    "  const b = globalThis.escapeAttribute(v);",
    "  const c = window['escapeHtml'](v);",
    "  return a + b + c;",
    "}",
    "",
  ].join("\n");
  assert.deepEqual(findBridgeReads(source).map((v) => v.line), [2, 3, 4]);
  assert.deepEqual(findBridgeReads(source).map((v) => v.name), [
    "window.escapeHtml", "globalThis.escapeAttribute", "window.escapeHtml",
  ]);
});

test("self-test: comments, strings and the static import are not bridge reads", () => {
  const source = [
    "import { escapeHtml, escapeAttribute } from './sanitize.js';",
    "// window.escapeHtml(v);",
    "const example = 'globalThis.escapeAttribute(v)';",
    "const safe = escapeHtml(v) + escapeAttribute(v);",
    "",
  ].join("\n");
  assert.deepEqual(findBridgeReads(source), []);
  const imported = staticSanitizeImports(source);
  assert.ok(imported.has("escapeHtml") && imported.has("escapeAttribute"));
});

test("self-test: only sanitize.js imports count as static escaper imports", () => {
  const source = [
    "import { escapeHtml } from './sanitize.js';",
    "import { escapeAttribute } from './unrelated.js';",
    "const escapeHtml2 = 1;",
    "",
  ].join("\n");
  const imported = staticSanitizeImports(source);
  assert.deepEqual([...imported].sort(), ["escapeHtml"]);
});
