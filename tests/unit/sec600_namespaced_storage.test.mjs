/**
 * sec600 hardening invariant #3 — per-user storage namespacing.
 *
 * A second, independent line of defence for the namespaced-storage fix:
 * modules that persist data belonging to a particular account must build the
 * storage key through a dedicated namespacing helper, never by concatenating
 * the current user id inline. A bare `localStorage.setItem('notes_' + id, v)`
 * looks per-user but shares one flat namespace: ids such as `1:2` can collide
 * across accounts, and a later refactor can silently drop the id while
 * keeping the global key. The prior fix put every such key behind a dedicated
 * builder that coerces the id and places it after a `:` separator; legacy
 * global literals survive only at explicit migration sites.
 *
 * The analysis is AST based (acorn): a mention of `localStorage.getItem` in a
 * comment or a string never becomes a CallExpression node. Both the storage
 * call side and the builder definition side are exported and driven against
 * synthetic sources — including real inline-key violations that must be
 * flagged — so the detectors cannot drift into always-passing stubs. This
 * suite complements (and must agree with) the earlier sec500 storage suite.
 */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "..", "..");

const OPTS = {
  ecmaVersion: "latest",
  sourceType: "module",
  allowHashBang: true,
  locations: true,
};

const STORAGE_HOSTS = new Set([
  "localStorage", "sessionStorage",
  "window.localStorage", "window.sessionStorage",
  "globalThis.localStorage", "globalThis.sessionStorage",
]);
const STORAGE_OPS = new Set(["getItem", "setItem", "removeItem"]);
const FN_KINDS = new Set([
  "FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression",
]);

/**
 * Modules owning per-account persisted data. `builders` are the only key
 * producers accepted for their storage calls; `allowedLiterals` /
 * `allowedConstants` are curated legacy/global keys permitted at explicit
 * migration or non-user-preference sites.
 */
const MODULES = [
  { rel: "src/js/state-helpers.js", builders: ["getRelationshipStorageKey"], allowedLiterals: [], allowedConstants: [] },
  { rel: "src/js/state.js", builders: ["getRelationshipStorageKey"], allowedLiterals: ["plexichat_relationships"], allowedConstants: [] },
  { rel: "src/js/notifications.js", builders: ["_storageKey", "_mutedStorageKey"], allowedLiterals: ["plexichat-sound-enabled", "plexichat-browser-notif"], allowedConstants: [] },
  { rel: "src/js/friends/notes/index.js", builders: ["personalNotesStorageKey"], allowedLiterals: ["plexichat-last-channel-id"], allowedConstants: ["PERSONAL_NOTES_KEY"] },
];

function walk(node, visit) {
  if (!node || typeof node !== "object") return;
  visit(node);
  for (const key of Object.keys(node)) {
    const value = node[key];
    if (Array.isArray(value)) {
      for (const child of value) walk(child, visit);
    } else if (value && typeof value === "object") {
      walk(value, visit);
    }
  }
}

function dotted(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "ThisExpression") return "this";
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

function isStorageCall(node) {
  if (node.type !== "CallExpression") return false;
  const callee = node.callee;
  if (callee.type !== "MemberExpression" || callee.computed
      || callee.property.type !== "Identifier") return false;
  return STORAGE_HOSTS.has(dotted(callee.object)) && STORAGE_OPS.has(callee.property.name);
}

/** Number of storage key arguments in `source`, regardless of approval. */
export function countStorageCalls(source) {
  const ast = parse(source, OPTS);
  let count = 0;
  walk(ast, (node) => {
    if (isStorageCall(node)) count += 1;
  });
  return count;
}

function isBuilderCall(node, builders) {
  if (!node || node.type !== "CallExpression") return false;
  const path = dotted(node.callee);
  const bare = path.includes(".") ? path.slice(path.lastIndexOf(".") + 1) : path;
  return builders.includes(bare);
}

/**
 * Storage key arguments not produced by an approved builder, an allowed
 * legacy constant, or an allowlisted global literal. An inline
 * `'notes_' + user.id` is always reported as `{ line, expr }`.
 */
export function findUnscopedKeys(source, opts = {}) {
  const builders = opts.builders || [];
  const allowedLiterals = opts.allowedLiterals || [];
  const allowedConstants = opts.allowedConstants || [];
  const ast = parse(source, OPTS);
  const validated = new Set();
  walk(ast, (node) => {
    let id = null;
    let init = null;
    if (node.type === "VariableDeclarator" && node.id.type === "Identifier") {
      id = node.id.name;
      init = node.init;
    } else if (node.type === "AssignmentExpression" && node.left.type === "Identifier") {
      id = node.left.name;
      init = node.right;
    }
    if (id && isBuilderCall(init, builders)) validated.add(id);
  });
  const offenders = [];
  walk(ast, (node) => {
    if (!isStorageCall(node)) return;
    const key = node.arguments[0];
    let approved = false;
    if (key && key.type === "Literal" && typeof key.value === "string") {
      approved = allowedLiterals.includes(key.value);
    } else if (key && key.type === "Identifier") {
      approved = allowedConstants.includes(key.name) || validated.has(key.name);
    } else {
      approved = isBuilderCall(key, builders);
    }
    if (!approved) {
      offenders.push({
        line: node.loc.start.line,
        expr: key ? source.slice(key.start, key.end) : "<no key>",
      });
    }
  });
  return offenders.sort((a, b) => a.line - b.line);
}

/** Functions whose declared/property name is one of `names`. */
function builderDefs(ast, names) {
  const defs = [];
  walk(ast, (node) => {
    if (node.type === "FunctionDeclaration" && node.id && names.includes(node.id.name)) {
      defs.push({ name: node.id.name, node, line: node.loc.start.line });
    } else if (node.type === "VariableDeclarator" && node.id.type === "Identifier"
        && names.includes(node.id.name) && node.init && FN_KINDS.has(node.init.type)) {
      defs.push({ name: node.id.name, node: node.init, line: node.loc.start.line });
    } else if (node.type === "Property" && node.key.type === "Identifier"
        && names.includes(node.key.name) && node.value && FN_KINDS.has(node.value.type)) {
      defs.push({ name: node.key.name, node: node.value, line: node.loc.start.line });
    }
  });
  return defs.sort((a, b) => a.line - b.line);
}

export function countBuilderDefs(source, names) {
  return builderDefs(parse(source, OPTS), names).length;
}

function isIdentityExpr(node) {
  if (!node) return false;
  if (node.type === "Identifier") {
    return /^(?:id|userId|owner)$/i.test(node.name) || /user/i.test(node.name);
  }
  if (node.type === "LogicalExpression") {
    return isIdentityExpr(node.left) || isIdentityExpr(node.right);
  }
  if (node.type === "MemberExpression") {
    return (node.property.type === "Identifier" && node.property.name === "id")
      || isIdentityExpr(node.object);
  }
  return false;
}

/**
 * Builders that interpolate an id without a `:` namespace or without coercion
 * (`String` / `encodeURIComponent`). A colon carried by a referenced string
 * constant (e.g. `PREFIX = 'notes:'`) counts as a separator.
 */
export function findUnsafeBuilders(source, opts = {}) {
  const names = opts.builders || [];
  const ast = parse(source, OPTS);
  const strings = new Map();
  walk(ast, (node) => {
    if (node.type !== "VariableDeclarator" || node.id.type !== "Identifier"
        || !node.init || node.init.type !== "Literal"
        || typeof node.init.value !== "string") return;
    strings.set(node.id.name, node.init.value);
  });
  const offenders = [];
  for (const def of builderDefs(ast, names)) {
    let separator = false;
    let coerced = false;
    walk(def.node, (node) => {
      if (node.type === "TemplateLiteral"
          && node.quasis.some((q) => String(q.value.cooked || "").includes(":"))) {
        separator = true;
      }
      if (node.type === "Identifier" && String(strings.get(node.name) || "").includes(":")) {
        separator = true;
      }
      if (node.type === "CallExpression") {
        const callee = dotted(node.callee);
        if ((callee === "String" || callee === "encodeURIComponent")
            && node.arguments.some(isIdentityExpr)) {
          coerced = true;
        }
      }
    });
    if (!separator || !coerced) {
      offenders.push({ name: def.name, line: def.line });
    }
  }
  return offenders.sort((a, b) => a.line - b.line);
}

test("per-user storage keys go through coercing, namespaced builders", () => {
  const offenders = [];
  let storageCalls = 0;
  let builderCount = 0;
  for (const spec of MODULES) {
    let source;
    try {
      source = readFileSync(join(CLIENT, spec.rel), "utf8");
    } catch (error) {
      offenders.push(`${spec.rel}: read-error: ${error.message}`);
      continue;
    }
    storageCalls += countStorageCalls(source);
    builderCount += countBuilderDefs(source, spec.builders);
    for (const hit of findUnscopedKeys(source, spec)) {
      offenders.push(`${spec.rel}:${hit.line} unscoped key ${hit.expr}`);
    }
    for (const hit of findUnsafeBuilders(source, spec)) {
      offenders.push(`${spec.rel}:${hit.line} unsafe builder ${hit.name}`);
    }
  }
  // Vacuous-pass guards: the real modules must contain real keys and builders.
  assert.ok(storageCalls >= 16, `expected per-user storage calls, saw ${storageCalls}`);
  assert.ok(builderCount >= 4, `expected the namespacing builders, saw ${builderCount}`);
  assert.deepEqual(offenders, [],
    `unscoped user storage keys:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("synthetic violation: an inline id-derived key is flagged", () => {
  const source = [
    "function load() {",
    "  return localStorage.getItem('notes_' + window.AppState.currentUser.id);",
    "}",
    "function save(v) {",
    "  sessionStorage.setItem('muted:' + userId, v);",
    "}",
    "",
  ].join("\n");
  assert.equal(countStorageCalls(source), 2);
  const hits = findUnscopedKeys(source);
  assert.deepEqual(hits.map((h) => h.line), [2, 5]);
  assert.match(hits[0].expr, /notes_/);
});

test("synthetic clean source: builder result, legacy constant and allowlisted keys pass", () => {
  const source = [
    "function notesKey(owner) { return `notes:${encodeURIComponent(String(owner))}`; }",
    "function load() { const key = notesKey(userId); return localStorage.getItem(key); }",
    "function migrate() { return localStorage.getItem(PERSONAL_NOTES_KEY); }",
    "function pref() { return localStorage.getItem('plexichat-sound-enabled'); }",
    "",
  ].join("\n");
  assert.deepEqual(findUnscopedKeys(source, {
    builders: ["notesKey"],
    allowedConstants: ["PERSONAL_NOTES_KEY"],
    allowedLiterals: ["plexichat-sound-enabled"],
  }), []);
});

test("synthetic violation: builders without a namespace or without coercion are flagged", () => {
  const raw = "function notesKey(owner) { return 'notes_' + owner; }\n";
  const noCoerce = "function notesKey(owner) { return `notes:${owner}`; }\n";
  for (const source of [raw, noCoerce]) {
    assert.deepEqual(findUnsafeBuilders(source, { builders: ["notesKey"] })
      .map((h) => h.name), ["notesKey"]);
  }
  const good = [
    "const KEY_PREFIX = 'notes:';",
    "function notesKey(owner) { return `${KEY_PREFIX}${encodeURIComponent(String(owner))}`; }",
    "",
  ].join("\n");
  assert.deepEqual(findUnsafeBuilders(good, { builders: ["notesKey"] }), []);
  assert.equal(countBuilderDefs(good, ["notesKey"]), 1);
});

test("synthetic sources: comments and string literals never become storage sinks", () => {
  const source = [
    "// localStorage.getItem('global:' + user.id);",
    'const text = "localStorage.setItem(\'notes_\' + id, value)";',
    "",
  ].join("\n");
  assert.equal(countStorageCalls(source), 0);
  assert.deepEqual(findUnscopedKeys(source), []);
  assert.deepEqual(findUnsafeBuilders(source, { builders: ["notesKey"] }), []);
});
