/**
 * SEC500 invariant (prototype-safe key copies): untrusted keys – from a
 * gateway frame, a JSON-parsed API payload or a stored preference – must never
 * be copied into a fresh plain `{}` with `out[key] = ...` or `Object.assign({},
 * source)`. `JSON.parse` keeps `__proto__` as an ordinary own key; both forms
 * use [[Set]], so that key reparents the new object and lets an inherited
 * `op`/`t`/`isAdmin` forge a dispatch or escalate a permission. The prior fix
 * added a dump-key filter at three copy boundaries and switched the ack-queue
 * snapshots to `Object.create(null)`.
 *
 * The analysis is acorn based: a `__proto__` mentioned in a comment or a
 * string literal that is never tested produces no guard evidence, and the
 * detectors are exported and exercised against synthetic fixtures so they
 * cannot silently become always-passing stubs.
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

const MODULES = [
  { rel: "src/js/snowflakes.js", checkAssign: false },
  { rel: "src/js/voice/ids.js", checkAssign: false },
  // The receive boundary only: websocket.js also has an unrelated outbound
  // `Object.assign({ op_type }, data)` sink that this suite does not own.
  { rel: "src/js/websocket.js", checkAssign: false },
  { rel: "src/js/live-update.js", checkDynamic: false },
  { rel: "src/js/api/channels.js", checkDynamic: false },
  { rel: "src/js/api/messages.js", checkDynamic: false },
  { rel: "src/js/api/channel-mgmt.js", checkDynamic: false },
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

function patternNames(node, out = []) {
  if (!node) return out;
  if (node.type === "VariableDeclaration") {
    for (const decl of node.declarations) patternNames(decl.id, out);
    return out;
  }
  if (node.type === "Identifier") out.push(node.name);
  else if (node.type === "ArrayPattern" || node.type === "ObjectPattern") {
    const items = node.type === "ArrayPattern" ? node.elements : node.properties;
    for (const item of items) patternNames(item, out);
  } else if (node.type === "RestElement") patternNames(node.argument, out);
  else if (node.type === "AssignmentPattern") patternNames(node.left, out);
  else if (node.type === "Property") patternNames(node.value, out);
  return out;
}

/** Identifiers initialised with a fresh, empty object literal `{}`. */
function plainMaps(ast) {
  const names = new Set();
  for (const node of allNodes(ast)) {
    if (node.type !== "VariableDeclarator" || node.id.type !== "Identifier"
        || !node.init || node.init.type !== "ObjectExpression") continue;
    if (node.init.properties.length === 0) names.add(node.id.name);
  }
  return names;
}

/** String values a node can see, following references to constant collections. */
function visibleStrings(node, ast) {
  const seen = new Set();
  const strings = new Map();
  for (const top of allNodes(ast)) {
    if (top.type === "VariableDeclarator" && top.id.type === "Identifier"
        && top.init && (top.init.type === "ArrayExpression"
          || (top.init.type === "NewExpression" && top.init.arguments.length))) {
      const values = allNodes(top.init)
        .filter((n) => n.type === "Literal" && typeof n.value === "string")
        .map((n) => n.value);
      if (values.length) strings.set(top.id.name, values);
    }
  }
  for (const child of allNodes(node)) {
    if (child.type === "Literal" && typeof child.value === "string") seen.add(child.value);
    if (child.type === "Identifier") {
      for (const value of strings.get(child.name) || []) seen.add(value);
    }
  }
  return seen;
}

/** Loops / forEach callbacks that copy object keys into a fresh `{}` map. */
function dynamicCopySites(ast) {
  const maps = plainMaps(ast);
  const sites = [];
  for (const node of allNodes(ast)) {
    let keyNames = [];
    let body = null;
    let iteratesKeys = false;
    if (node.type === "ForOfStatement" || node.type === "ForInStatement") {
      keyNames = patternNames(node.left);
      body = node.body;
      iteratesKeys = node.type === "ForInStatement"
        || allNodes(node.right).some((n) => n.type === "CallExpression"
          && ["keys", "entries", "values"].includes(
            dottedName(n.callee).split(".").pop()));
    } else if (node.type === "CallExpression" && !node.computed
        && node.callee.type === "MemberExpression"
        && node.callee.property.type === "Identifier"
        && ["forEach", "map"].includes(node.callee.property.name)) {
      const fn = node.arguments[0];
      if (!fn || !FN_KINDS.has(fn.type)) continue;
      keyNames = fn.params.length ? patternNames(fn.params[0]) : [];
      body = fn.body;
      iteratesKeys = allNodes(node.callee.object).some((n) => n.type === "CallExpression"
        && ["keys", "entries", "values"].includes(dottedName(n.callee).split(".").pop()));
    }
    if (!body || !iteratesKeys || keyNames.length === 0) continue;
    const writes = [];
    for (const child of allNodes(body)) {
      if (child.type !== "AssignmentExpression" || child.left.type !== "MemberExpression"
          || !child.left.computed || child.left.property.type !== "Identifier") continue;
      if (!keyNames.includes(child.left.property.name)) continue;
      if (child.left.object.type !== "Identifier" || !maps.has(child.left.object.name)) continue;
      writes.push(child);
    }
    if (writes.length) {
      sites.push({ node, body, keyNames, writes, line: node.loc.start.line });
    }
  }
  return sites;
}

/**
 * Dynamic key writes into a fresh `{}` that lack a dump-key filter. A guard is
 * an `if` in the copy body whose visible strings include all three dangerous
 * names (direct comparisons or a referenced `Set`/array constant).
 */
export function findUnsafeDynamicKeyCopies(source) {
  const ast = parse(source, OPTS);
  const offenders = [];
  for (const site of dynamicCopySites(ast)) {
    const strings = visibleStrings(site.body, ast);
    const hasGuard = allNodes(site.body).some((n) => n.type === "IfStatement")
      && DUMP_KEYS.every((key) => strings.has(key));
    if (!hasGuard) {
      for (const write of site.writes) {
        offenders.push({
          line: write.loc.start.line,
          expr: source.slice(write.start, write.end),
        });
      }
    }
  }
  return offenders.sort((a, b) => a.line - b.line);
}

/** Count of dynamic key writes into `{}`, guarded or not. */
export function countDynamicKeyWrites(source) {
  const ast = parse(source, OPTS);
  return dynamicCopySites(ast).reduce((sum, site) => sum + site.writes.length, 0);
}

function isFreshNullMap(node) {
  return node && node.type === "CallExpression"
    && dottedName(node.callee) === "Object.create"
    && node.arguments.length === 1
    && node.arguments[0].type === "Literal"
    && node.arguments[0].value === null;
}

function isDynamicSource(node) {
  return Boolean(node)
    && ["Identifier", "MemberExpression", "CallExpression"].includes(node.type);
}

export function countFreshMapAssigns(source) {
  const ast = parse(source, OPTS);
  let count = 0;
  for (const node of allNodes(ast)) {
    if (node.type !== "CallExpression" || dottedName(node.callee) !== "Object.assign") continue;
    const target = node.arguments[0];
    if ((target && target.type === "ObjectExpression") || isFreshNullMap(target)) count += 1;
  }
  return count;
}

/** `Object.assign({}, dynamicSource)` sinks that can be reparented. */
export function findUnsafePlainObjectAssigns(source) {
  const ast = parse(source, OPTS);
  const offenders = [];
  for (const node of allNodes(ast)) {
    if (node.type !== "CallExpression" || dottedName(node.callee) !== "Object.assign") continue;
    const target = node.arguments[0];
    if (!target || target.type !== "ObjectExpression" || target.properties.length !== 0) continue;
    if (node.arguments.slice(1).some(isDynamicSource)) {
      offenders.push({ line: node.loc.start.line, expr: "Object.assign({}, ...)" });
    }
  }
  return offenders.sort((a, b) => a.line - b.line);
}

test("untrusted keys never enter a fresh plain map without a dump-key filter", () => {
  const offenders = [];
  let dynamicWrites = 0;
  let freshAssigns = 0;
  for (const spec of MODULES) {
    const source = readFileSync(join(CLIENT, spec.rel), "utf8");
    dynamicWrites += countDynamicKeyWrites(source);
    freshAssigns += countFreshMapAssigns(source);
    if (spec.checkDynamic !== false) {
      for (const hit of findUnsafeDynamicKeyCopies(source)) {
        offenders.push(`${spec.rel}:${hit.line} unfiltered key write ${hit.expr}`);
      }
    }
    if (spec.checkAssign) {
      for (const hit of findUnsafePlainObjectAssigns(source)) {
        offenders.push(`${spec.rel}:${hit.line} ${hit.expr}`);
      }
    }
  }
  // Vacuous-pass guards: real copy sites and safe fresh-map targets must exist.
  assert.ok(dynamicWrites >= 3, `expected real dynamic key writes, saw ${dynamicWrites}`);
  assert.ok(freshAssigns >= 4, `expected fresh safe map targets, saw ${freshAssigns}`);
  assert.deepEqual(offenders, [],
    `prototype-polluting copies:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("self-test: an unfiltered dynamic key write is flagged", () => {
  const source = [
    "function normalize(value) {",
    "  const out = {};",
    "  for (const [key, item] of Object.entries(value)) {",
    "    out[key] = item;",
    "  }",
    "  return out;",
    "}",
    "",
  ].join("\n");
  const hits = findUnsafeDynamicKeyCopies(source);
  assert.deepEqual(hits.map((h) => h.line), [4]);
  assert.equal(countDynamicKeyWrites(source), 1);
});

test("self-test: Set-based and explicit dump-key filters are accepted", () => {
  const setGuard = [
    "const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);",
    "function normalize(value) {",
    "  const out = {};",
    "  Object.keys(value).forEach(function (key) {",
    "    if (UNSAFE.has(key)) return;",
    "    out[key] = value[key];",
    "  });",
    "  return out;",
    "}",
    "",
  ].join("\n");
  assert.deepEqual(findUnsafeDynamicKeyCopies(setGuard), []);
  assert.equal(countDynamicKeyWrites(setGuard), 1);

  const inlineGuard = [
    "function normalize(value) {",
    "  const out = {};",
    "  for (const key of Object.keys(value)) {",
    "    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;",
    "    out[key] = value[key];",
    "  }",
    "  return out;",
    "}",
    "",
  ].join("\n");
  assert.deepEqual(findUnsafeDynamicKeyCopies(inlineGuard), []);
});

test("self-test: Object.assign into {} is flagged, Object.create(null) is not", () => {
  const raw = "const merged = Object.assign({}, untrusted, { rev: 1 });\n";
  assert.deepEqual(findUnsafePlainObjectAssigns(raw).map((h) => h.line), [1]);
  assert.equal(countFreshMapAssigns(raw), 1);

  const safe = "const merged = Object.assign(Object.create(null), untrusted);\n";
  assert.deepEqual(findUnsafePlainObjectAssigns(safe), []);
  assert.equal(countFreshMapAssigns(safe), 1);

  const literal = "const merged = Object.assign({}, { a: 1 }, { b: 2 });\n";
  assert.deepEqual(findUnsafePlainObjectAssigns(literal), []);
});

test("self-test: comments and strings provide neither sinks nor guards", () => {
  const source = [
    "// const out = {}; for (const key of Object.keys(v)) out[key] = v[key];",
    "// if (UNSAFE.has(key)) continue;  __proto__ constructor prototype",
    "const text = \"Object.assign({}, untrusted)\";",
    "",
  ].join("\n");
  assert.equal(countDynamicKeyWrites(source), 0);
  assert.deepEqual(findUnsafeDynamicKeyCopies(source), []);
  assert.equal(countFreshMapAssigns(source), 0);
  assert.deepEqual(findUnsafePlainObjectAssigns(source), []);
});
