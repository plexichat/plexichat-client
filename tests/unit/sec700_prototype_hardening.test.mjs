/**
 * SEC700 invariants #3a/#3b — own-property permission reads and no bare
 * `__proto__` writes.
 *
 * #3a  Server ids and permission names arrive from URLs, invites, gateway
 *      frames and API payloads. An inherited lookup (`AppState.permissions[id]`
 *      / `perms[key]`) resolves `__proto__`, `constructor` or any polluted
 *      Object.prototype key as a real grant. The fix routes both lookups
 *      through `Object.prototype.hasOwnProperty.call`.
 *
 * #3b  `JSON.parse` keeps `__proto__` as an ordinary own key. Copying it with
 *      `out[key] = ...` into a fresh `{}` invokes the inherited setter and
 *      reparents the object, so inherited `op`/`t`/`isAdmin` values can forge a
 *      dispatch or escalate a permission. The fix drops dump keys at every
 *      untrusted copy boundary and materializes id-keyed state buckets with
 *      `Object.defineProperty` instead of a bare bracket write.
 *
 * All detectors are acorn based: comments and string literals never become
 * expression nodes, and each detector is exercised against synthetic sources
 * (including genuine violations) so it cannot become an always-passing stub.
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

const DUMP_KEYS = ["__proto__", "constructor", "prototype"];
const FN_KINDS = new Set([
  "FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression",
]);
const HAS_OWN_CALL = "Object.prototype.hasOwnProperty.call";

/** Copy boundaries hardened against a `__proto__` reparenting write. */
const COPY_MODULES = [
  "src/js/api/users.js",
  "src/js/websocket.js",
  "src/js/snowflakes.js",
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

function parentIndex(ast) {
  const parent = new Map();
  const stack = [ast];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;
    for (const key of Object.keys(node)) {
      const value = node[key];
      if (Array.isArray(value)) {
        for (const child of value) {
          if (child && typeof child === "object") {
            parent.set(child, node);
            stack.push(child);
          }
        }
      } else if (value && typeof value === "object") {
        parent.set(value, node);
        stack.push(value);
      }
    }
  }
  return parent;
}

function enclosingFunction(node, parent) {
  let cursor = node;
  while (parent.has(cursor)) {
    cursor = parent.get(cursor);
    if (FN_KINDS.has(cursor.type)) return cursor;
  }
  return null;
}

function isWriteTarget(node, parent) {
  const p = parent.get(node);
  if (!p) return false;
  if (p.type === "AssignmentExpression" || p.type === "UpdateExpression") return p.left === node;
  if (p.type === "UnaryExpression" && p.operator === "delete") return p.argument === node;
  return false;
}

// ---- #3a: own-property permission reads ------------------------------------

/** Names of functions that really delegate to hasOwnProperty.call. */
function hasOwnHelpers(ast) {
  const names = new Set(["hasOwn"]); // canonical helper name
  for (const node of allNodes(ast)) {
    if (node.type !== "VariableDeclarator" || node.id.type !== "Identifier") continue;
    if (!node.init || !FN_KINDS.has(node.init.type)) continue;
    if (allNodes(node.init).some((n) => n.type === "CallExpression"
        && dotted(n.callee) === HAS_OWN_CALL)) {
      names.add(node.id.name);
    }
  }
  return names;
}

function guardedByHasOwn(fn, objectName, helpers) {
  for (const node of allNodes(fn)) {
    if (node.type !== "CallExpression") continue;
    const callee = dotted(node.callee);
    const bare = callee.includes(".") ? callee.slice(callee.lastIndexOf(".") + 1) : callee;
    if (callee !== HAS_OWN_CALL && !helpers.has(bare)) continue;
    const first = node.arguments[0];
    if (first && dotted(first) === objectName) return true;
  }
  return false;
}

/**
 * Dynamic reads of a permission map with no hasOwnProperty guard in the
 * enclosing function. Literal-key reads and write targets are not reads of an
 * attacker-chosen key and are ignored.
 */
export function findBarePermissionReads(
  source,
  objects = ["AppState.permissions", "permissionsMap", "perms"],
) {
  const ast = parse(source, OPTS);
  const parent = parentIndex(ast);
  const helpers = hasOwnHelpers(ast);
  const hits = [];
  for (const node of allNodes(ast)) {
    if (node.type !== "MemberExpression" || !node.computed) continue;
    if (node.property.type === "Literal") continue;
    const object = dotted(node.object);
    if (!objects.includes(object)) continue;
    if (isWriteTarget(node, parent)) continue;
    const fn = enclosingFunction(node, parent);
    if (fn && guardedByHasOwn(fn, object, helpers)) continue;
    hits.push({ line: node.loc.start.line, object, expr: source.slice(node.start, node.end) });
  }
  return hits.sort((a, b) => a.line - b.line);
}

/** All dynamic reads of the given maps, guarded or not (vacuous-pass guard). */
export function countDynamicPermissionReads(
  source,
  objects = ["AppState.permissions", "permissionsMap", "perms"],
) {
  const ast = parse(source, OPTS);
  const parent = parentIndex(ast);
  let count = 0;
  for (const node of allNodes(ast)) {
    if (node.type !== "MemberExpression" || !node.computed) continue;
    if (node.property.type === "Literal") continue;
    if (!objects.includes(dotted(node.object))) continue;
    if (isWriteTarget(node, parent)) continue;
    count += 1;
  }
  return count;
}

// ---- #3b: no bare __proto__ writes -----------------------------------------

/** Identifiers initialized with a fresh, empty object literal `{}`. */
function freshPlainMaps(ast) {
  const maps = new Set();
  for (const node of allNodes(ast)) {
    if (node.type !== "VariableDeclarator" || node.id.type !== "Identifier") continue;
    if (!node.init || node.init.type !== "ObjectExpression") continue;
    if (node.init.properties.length === 0) maps.add(node.id.name);
  }
  return maps;
}

/** Constant collections (Set/array) and the strings they contain. */
function dumpKeyCollections(ast) {
  const collections = new Map();
  for (const node of allNodes(ast)) {
    if (node.type !== "VariableDeclarator" || node.id.type !== "Identifier") continue;
    const init = node.init;
    if (!init || !(init.type === "ArrayExpression"
        || (init.type === "NewExpression" && init.arguments.length))) continue;
    const values = allNodes(init)
      .filter((n) => n.type === "Literal" && typeof n.value === "string")
      .map((n) => n.value);
    if (values.length) collections.set(node.id.name, new Set(values));
  }
  return collections;
}

/** A direct `obj.__proto__ = ...` / `obj['__proto__'] = ...` write target. */
function isProtoTarget(left) {
  if (!left || left.type !== "MemberExpression") return false;
  if (left.computed) {
    return left.property.type === "Literal" && left.property.value === "__proto__";
  }
  return left.property.type === "Identifier" && left.property.name === "__proto__";
}

/** `plainMap[dynamicKey] = value` where the map was minted as a fresh `{}`. */
function isKeyedPlainWrite(node, maps) {
  if (node.type !== "AssignmentExpression") return false;
  const left = node.left;
  if (!left || left.type !== "MemberExpression" || !left.computed) return false;
  if (left.property.type === "Literal") return false;
  return left.object.type === "Identifier" && maps.has(left.object.name);
}

/**
 * True when a function contains a dump-key filter: all three dangerous names
 * are visible (literal comparisons or a referenced Set/array) and are used in
 * a conditional or a `.has(...)` membership test.
 */
function hasDumpGuard(fn, collections) {
  const strings = new Set();
  let usesConditional = false;
  for (const node of allNodes(fn)) {
    if (node.type === "Literal" && typeof node.value === "string") strings.add(node.value);
    if (node.type === "Identifier") {
      for (const value of collections.get(node.name) || []) strings.add(value);
    }
    if (node.type === "IfStatement") usesConditional = true;
    if (node.type === "CallExpression" && dotted(node.callee).endsWith(".has")) {
      usesConditional = true;
    }
  }
  return usesConditional && DUMP_KEYS.every((key) => strings.has(key));
}

/**
 * Bare `__proto__` writes: literal reparenting assignments plus unfiltered
 * dynamic-key writes into a fresh plain `{}`. Returns `{ line, kind, expr }`.
 */
export function findBareProtoWrites(source) {
  const ast = parse(source, OPTS);
  const parent = parentIndex(ast);
  const maps = freshPlainMaps(ast);
  const collections = dumpKeyCollections(ast);
  const offenders = [];
  for (const node of allNodes(ast)) {
    if (node.type !== "AssignmentExpression") continue;
    if (isProtoTarget(node.left)) {
      offenders.push({
        line: node.loc.start.line,
        kind: "literal",
        expr: source.slice(node.start, node.end),
      });
      continue;
    }
    if (!isKeyedPlainWrite(node, maps)) continue;
    const fn = enclosingFunction(node, parent);
    if (fn && hasDumpGuard(fn, collections)) continue;
    offenders.push({
      line: node.loc.start.line,
      kind: "dynamic",
      expr: source.slice(node.start, node.end),
    });
  }
  return offenders.sort((a, b) => a.line - b.line || a.kind.localeCompare(b.kind));
}

/** Dynamic writes into a fresh `{}` that the detector judged guarded. */
export function countGuardedPlainWrites(source) {
  const ast = parse(source, OPTS);
  const parent = parentIndex(ast);
  const maps = freshPlainMaps(ast);
  const collections = dumpKeyCollections(ast);
  let count = 0;
  for (const node of allNodes(ast)) {
    if (!isKeyedPlainWrite(node, maps)) continue;
    const fn = enclosingFunction(node, parent);
    if (fn && hasDumpGuard(fn, collections)) count += 1;
  }
  return count;
}

/** Explicit dump-key Set/array constant at a module's copy boundary. */
export function hasDumpKeyFilter(source) {
  const ast = parse(source, OPTS);
  for (const values of dumpKeyCollections(ast).values()) {
    if (DUMP_KEYS.every((key) => values.has(key))) return true;
  }
  return false;
}

/** `Object.defineProperty(target, dynamicKey, ...)` calls. */
export function definePropertyWrites(source, targetName) {
  const ast = parse(source, OPTS);
  const hits = [];
  for (const node of allNodes(ast)) {
    if (node.type !== "CallExpression") continue;
    if (dotted(node.callee) !== "Object.defineProperty") continue;
    const target = node.arguments[0];
    const key = node.arguments[1];
    if (!target || dotted(target) !== targetName) continue;
    if (!key || key.type === "Literal") continue;
    hits.push({ line: node.loc.start.line, expr: source.slice(node.start, node.end) });
  }
  return hits;
}

/** hasOwnProperty guards for a given map name. */
export function ownKeyGuards(source, objectName) {
  const ast = parse(source, OPTS);
  let count = 0;
  for (const node of allNodes(ast)) {
    if (node.type !== "CallExpression" || dotted(node.callee) !== HAS_OWN_CALL) continue;
    const first = node.arguments[0];
    if (first && dotted(first) === objectName) count += 1;
  }
  return count;
}

// ---- real-source invariants ------------------------------------------------

const permissionSource = readFileSync(
  join(CLIENT, "src/js/modules/servers/permissions.js"), "utf8",
);
const stateSource = readFileSync(join(CLIENT, "src/js/state.js"), "utf8");

test("permission lookups read own properties only", () => {
  const offenders = findBarePermissionReads(permissionSource);
  // hasOwn is a real Object.prototype.hasOwnProperty.call helper, not a stub.
  assert.match(permissionSource, /Object\.prototype\.hasOwnProperty\.call/);
  assert.equal(countDynamicPermissionReads(permissionSource), 2,
    "expected both the per-server map read and the per-key grant read");
  assert.deepEqual(offenders, [],
    `inherited permission reads:\n${offenders.map((o) => `  ${o.line}: ${o.expr}`).join("\n")}`);
});

test("state id buckets use own-key guards and defineProperty, never a bare write", () => {
  assert.ok(ownKeyGuards(stateSource, "grouped") >= 1,
    "state buckets must check own keys before reading");
  assert.ok(definePropertyWrites(stateSource, "grouped").length >= 1,
    "state buckets must be materialized with Object.defineProperty");
  const literalWrites = findBareProtoWrites(stateSource)
    .filter((hit) => hit.kind === "literal");
  assert.deepEqual(literalWrites, [], "no literal __proto__ write may remain");
});

test("untrusted copy boundaries drop dump keys instead of reparenting `{}`", () => {
  const offenders = [];
  let guarded = 0;
  for (const rel of COPY_MODULES) {
    const source = readFileSync(join(CLIENT, rel), "utf8");
    assert.equal(hasDumpKeyFilter(source), true, `${rel} lacks a dump-key filter`);
    guarded += countGuardedPlainWrites(source);
    for (const hit of findBareProtoWrites(source)) {
      offenders.push(`${rel}:${hit.line} ${hit.kind} ${hit.expr}`);
    }
  }
  assert.ok(guarded >= 3, `expected real guarded copy writes, saw ${guarded}`);
  assert.deepEqual(offenders, [],
    `bare __proto__ writes:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

// ---- synthetic-violation self-tests ----------------------------------------

test("self-test: inherited permission reads are flagged", () => {
  const source = [
    "function hasPermission(serverId) {",
    "  const permissionsMap = AppState.permissions;",
    "  const perms = permissionsMap[serverId];",
    "  return !!perms[serverId];",
    "}",
    "",
  ].join("\n");
  const hits = findBarePermissionReads(source);
  assert.deepEqual(hits.map((h) => h.line), [3, 4]);
  assert.equal(countDynamicPermissionReads(source), 2);
});

test("self-test: hasOwnProperty guards make the same reads clean", () => {
  const source = [
    "const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);",
    "function hasPermission(serverId) {",
    "  const permissionsMap = AppState.permissions;",
    "  if (!hasOwn(permissionsMap, serverId)) return false;",
    "  const perms = permissionsMap[serverId];",
    "  const grant = (key) => hasOwn(perms, key) && !!perms[key];",
    "  return grant(serverId);",
    "}",
    "",
  ].join("\n");
  assert.deepEqual(findBarePermissionReads(source), []);
  assert.equal(countDynamicPermissionReads(source), 2);
  // A helper that merely mentions hasOwnProperty in a comment grants nothing.
  const stub = "// hasOwn = Object.prototype.hasOwnProperty.call\n"
    + "function f(k){ return AppState.permissions[k]; }\n";
  assert.deepEqual(findBarePermissionReads(stub).map((h) => h.line), [2]);
});

test("self-test: bare __proto__ writes are flagged (literal and dynamic)", () => {
  const source = [
    "const out = {};",
    "function normalize(value) {",
    "  for (const key of Object.keys(value)) {",
    "    out[key] = value[key];",
    "  }",
    "  out['__proto__'] = {};",
    "  out.__proto__ = {};",
    "  return out;",
    "}",
    "",
  ].join("\n");
  const hits = findBareProtoWrites(source);
  assert.deepEqual(hits.map((h) => h.line), [4, 6, 7]);
  assert.deepEqual(hits.map((h) => h.kind), ["dynamic", "literal", "literal"]);
});

test("self-test: dump filters and null-prototype maps are clean", () => {
  const filtered = [
    "const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);",
    "const out = {};",
    "function normalize(value) {",
    "  for (const key of Object.keys(value)) {",
    "    if (UNSAFE.has(key)) continue;",
    "    out[key] = value[key];",
    "  }",
    "  return out;",
    "}",
    "",
  ].join("\n");
  assert.deepEqual(findBareProtoWrites(filtered), []);
  assert.equal(countGuardedPlainWrites(filtered), 1);
  assert.equal(hasDumpKeyFilter(filtered), true);

  const nullMap = "const out = Object.create(null);\nfunction f(k, v) { out[k] = v; }\n";
  assert.deepEqual(findBareProtoWrites(nullMap), []);

  const defineProperty = [
    "const grouped = {};",
    "function bucket(key) {",
    "  if (!Object.prototype.hasOwnProperty.call(grouped, key)) {",
    "    Object.defineProperty(grouped, key, { value: [], configurable: true });",
    "  }",
    "  return grouped[key];",
    "}",
    "",
  ].join("\n");
  assert.deepEqual(findBareProtoWrites(defineProperty), []);
  assert.equal(definePropertyWrites(defineProperty, "grouped").length, 1);
});

test("self-test: comments and strings provide neither sinks nor filters", () => {
  const source = [
    "// out['__proto__'] = {}; out.__proto__ = {};",
    "const note = \"out[key] = value; __proto__ constructor prototype\";",
    "",
  ].join("\n");
  assert.deepEqual(findBareProtoWrites(source), []);
  assert.equal(countGuardedPlainWrites(source), 0);
  // A string literal that lists the dump keys is not a module-level filter.
  assert.equal(hasDumpKeyFilter(source), false);
  assert.equal(definePropertyWrites(source, "grouped").length, 0);
});
