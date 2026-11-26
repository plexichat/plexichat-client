/**
 * SEC500 invariant (per-user storage namespacing): modules that persist data
 * belonging to a particular account must build the localStorage key through a
 * dedicated namespacing helper, never by concatenating the current user id
 * inline. A bare `localStorage.setItem('notes_' + user.id, ...)` looks
 * per-user but shares one flat namespace: ids such as `1:2` can collide across
 * accounts, and a future refactor can silently drop the id while keeping the
 * global key. The prior fixes put every such key behind one of four builders
 * (`getRelationshipStorageKey`, `_storageKey`/`_mutedStorageKey`,
 * `personalNotesStorageKey`) that coerce the id and place it after a `:`;
 * legacy global literals survive only at explicit migration sites.
 *
 * The check is AST based (acorn): a mention of `localStorage.getItem` in a
 * comment or a string never becomes a CallExpression. Both the storage-call
 * side and the builder-definition side are exported and driven against
 * synthetic fixtures so the analyser cannot become an always-passing stub.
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
 * `allowedConstants` are the explicitly curated legacy/global keys that are
 * permitted (migration reads and non-user preferences).
 */
const MODULES = [
  {
    rel: "src/js/state-helpers.js",
    builders: ["getRelationshipStorageKey"],
    allowedLiterals: [],
    allowedConstants: [],
  },
  {
    rel: "src/js/state.js",
    builders: ["getRelationshipStorageKey"],
    allowedLiterals: ["plexichat_relationships"],
    allowedConstants: [],
  },
  {
    rel: "src/js/notifications.js",
    builders: ["_storageKey", "_mutedStorageKey"],
    allowedLiterals: ["plexichat-sound-enabled", "plexichat-browser-notif"],
    allowedConstants: [],
  },
  {
    rel: "src/js/friends/notes/index.js",
    builders: ["personalNotesStorageKey"],
    allowedLiterals: ["plexichat-last-channel-id"],
    allowedConstants: ["PERSONAL_NOTES_KEY"],
  },
];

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

function dottedName(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "ThisExpression") return "this";
  if (node.type === "MemberExpression") {
    if (node.computed) {
      if (node.property.type !== "Literal" || typeof node.property.value !== "string") return "";
      const base = dottedName(node.object);
      return base ? `${base}.${node.property.value}` : "";
    }
    if (node.property.type !== "Identifier") return "";
    const base = dottedName(node.object);
    return base ? `${base}.${node.property.name}` : node.property.name;
  }
  return "";
}

function isStorageCall(node) {
  if (node.type !== "CallExpression") return false;
  const callee = node.callee;
  if (callee.type !== "MemberExpression" || callee.computed
      || callee.property.type !== "Identifier") return false;
  return STORAGE_HOSTS.has(dottedName(callee.object))
    && STORAGE_OPS.has(callee.property.name);
}

/** Number of storage key arguments in `source`, regardless of approval. */
export function countStorageKeyCalls(source) {
  const ast = parse(source, OPTS);
  return allNodes(ast).filter(isStorageCall).length;
}

/**
 * Any storage key argument that is not produced by an approved builder, an
 * allowed legacy constant, or an explicitly allowlisted global literal.
 * An inline `'notes_' + user.id` is therefore always reported.
 */
export function findUnscopedStorageKeys(source, opts = {}) {
  const builders = opts.builders || [];
  const allowedLiterals = opts.allowedLiterals || [];
  const allowedConstants = opts.allowedConstants || [];
  const ast = parse(source, OPTS);
  const isBuilderCall = (node) => {
    if (!node || node.type !== "CallExpression") return false;
    const name = dottedName(node.callee);
    const bare = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : name;
    return builders.includes(bare);
  };
  // Variables initialised from a builder (`const key = personalNotesKey(id)`).
  const validated = new Set();
  for (const node of allNodes(ast)) {
    let id = null;
    let init = null;
    if (node.type === "VariableDeclarator" && node.id.type === "Identifier") {
      id = node.id.name;
      init = node.init;
    } else if (node.type === "AssignmentExpression" && node.left.type === "Identifier") {
      id = node.left.name;
      init = node.right;
    }
    if (id && isBuilderCall(init)) validated.add(id);
  }
  const offenders = [];
  for (const node of allNodes(ast)) {
    if (!isStorageCall(node)) continue;
    const key = node.arguments[0];
    let approved = false;
    if (key && key.type === "Literal" && typeof key.value === "string") {
      approved = allowedLiterals.includes(key.value);
    } else if (key && key.type === "Identifier") {
      approved = allowedConstants.includes(key.name) || validated.has(key.name);
    } else {
      approved = isBuilderCall(key);
    }
    if (!approved) {
      offenders.push({
        line: node.loc.start.line,
        expr: key ? source.slice(key.start, key.end) : "<no key>",
      });
    }
  }
  return offenders.sort((a, b) => a.line - b.line);
}

/** Function nodes whose declared name is one of `names` (methods included). */
function builderDefinitions(ast, names) {
  const defs = [];
  for (const node of allNodes(ast)) {
    if (node.type === "FunctionDeclaration" && node.id && names.includes(node.id.name)) {
      defs.push({ name: node.id.name, node, line: node.loc.start.line });
    } else if (node.type === "VariableDeclarator" && node.id.type === "Identifier"
        && names.includes(node.id.name) && node.init && FN_KINDS.has(node.init.type)) {
      defs.push({ name: node.id.name, node: node.init, line: node.loc.start.line });
    } else if (node.type === "Property" && node.key.type === "Identifier"
        && names.includes(node.key.name) && node.value && FN_KINDS.has(node.value.type)) {
      defs.push({ name: node.key.name, node: node.value, line: node.loc.start.line });
    }
  }
  return defs.sort((a, b) => a.line - b.line);
}

export function countBuilderDefinitions(source, names) {
  return builderDefinitions(parse(source, OPTS), names).length;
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
 * constant (e.g. `KEY_PREFIX = 'notes:'`) counts as a separator.
 */
export function findUnnamespacedKeyBuilders(source, opts = {}) {
  const names = opts.builders || [];
  const ast = parse(source, OPTS);
  const strings = new Map();
  for (const node of allNodes(ast)) {
    if (node.type !== "VariableDeclarator" || node.id.type !== "Identifier"
        || !node.init || node.init.type !== "Literal"
        || typeof node.init.value !== "string") continue;
    strings.set(node.id.name, node.init.value);
  }
  const offenders = [];
  for (const def of builderDefinitions(ast, names)) {
    let separator = false;
    let coercedId = false;
    for (const node of allNodes(def.node)) {
      if (node.type === "TemplateLiteral"
          && node.quasis.some((q) => String(q.value.cooked || "").includes(":"))) {
        separator = true;
      }
      if (node.type === "Identifier" && String(strings.get(node.name) || "").includes(":")) {
        separator = true;
      }
      if (node.type === "CallExpression") {
        const callee = dottedName(node.callee);
        if ((callee === "String" || callee === "encodeURIComponent")
            && node.arguments.some(isIdentityExpr)) {
          coercedId = true;
        }
      }
    }
    if (!separator || !coercedId) {
      offenders.push({ name: def.name, line: def.line });
    }
  }
  return offenders.sort((a, b) => a.line - b.line);
}

test("per-user localStorage keys go through coercing, namespaced builders", () => {
  const offenders = [];
  let storageCalls = 0;
  let builderDefs = 0;
  for (const spec of MODULES) {
    const source = readFileSync(join(CLIENT, spec.rel), "utf8");
    storageCalls += countStorageKeyCalls(source);
    builderDefs += countBuilderDefinitions(source, spec.builders);
    for (const hit of findUnscopedStorageKeys(source, spec)) {
      offenders.push(`${spec.rel}:${hit.line} unscoped key ${hit.expr}`);
    }
    for (const hit of findUnnamespacedKeyBuilders(source, spec)) {
      offenders.push(`${spec.rel}:${hit.line} unsafe builder ${hit.name}`);
    }
  }
  // Vacuous-pass guards: the real modules must contain real keys and builders.
  assert.ok(storageCalls >= 16, `expected per-user storage calls, saw ${storageCalls}`);
  assert.ok(builderDefs >= 4, `expected four key builders, saw ${builderDefs}`);
  assert.deepEqual(offenders, [],
    `unscoped user storage keys:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("self-test: an inline id-derived key is flagged", () => {
  const source = [
    "function load() {",
    "  return localStorage.getItem('notes_' + window.AppState.currentUser.id);",
    "}",
    "function save(v) {",
    "  sessionStorage.setItem('muted:' + userId, v);",
    "}",
    "",
  ].join("\n");
  const hits = findUnscopedStorageKeys(source);
  assert.deepEqual(hits.map((h) => h.line), [2, 5]);
  assert.match(hits[0].expr, /notes_/);
});

test("self-test: a builder result, a legacy constant and allowlisted keys are accepted", () => {
  const source = [
    "function notesKey(owner) { return `notes:${encodeURIComponent(String(owner))}`; }",
    "function load() { const key = notesKey(userId); return localStorage.getItem(key); }",
    "function migrate() { return localStorage.getItem(PERSONAL_NOTES_KEY); }",
    "function pref() { return localStorage.getItem('plexichat-sound-enabled'); }",
    "",
  ].join("\n");
  assert.deepEqual(findUnscopedStorageKeys(source, {
    builders: ["notesKey"],
    allowedConstants: ["PERSONAL_NOTES_KEY"],
    allowedLiterals: ["plexichat-sound-enabled"],
  }), []);
});

test("self-test: builders without a namespace or without coercion are flagged", () => {
  const raw = "function notesKey(owner) { return 'notes_' + owner; }\n";
  const noCoerce = "function notesKey(owner) { return `notes:${owner}`; }\n";
  for (const source of [raw, noCoerce]) {
    assert.deepEqual(findUnnamespacedKeyBuilders(source, { builders: ["notesKey"] })
      .map((h) => h.name), ["notesKey"]);
  }
  const good = [
    "const KEY_PREFIX = 'notes:';",
    "function notesKey(owner) { return `${KEY_PREFIX}${encodeURIComponent(String(owner))}`; }",
    "",
  ].join("\n");
  assert.deepEqual(findUnnamespacedKeyBuilders(good, { builders: ["notesKey"] }), []);
  assert.equal(countBuilderDefinitions(good, ["notesKey"]), 1);
});

test("self-test: comments and string literals never become storage sinks", () => {
  const source = [
    "// localStorage.getItem('global:' + user.id);",
    "const text = \"localStorage.setItem('notes_' + id, value)\";",
    "",
  ].join("\n");
  assert.equal(countStorageKeyCalls(source), 0);
  assert.deepEqual(findUnscopedStorageKeys(source), []);
  assert.deepEqual(findUnnamespacedKeyBuilders(source, { builders: ["notesKey"] }), []);
});
