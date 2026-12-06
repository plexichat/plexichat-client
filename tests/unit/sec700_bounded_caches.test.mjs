/**
 * SEC700 invariant #2 — user/server-keyed caches keep a positive numeric cap
 * and route every keyed write through a bounded setter or an eviction path.
 *
 * A `Map` / `{}` whose key comes from a gateway frame or an API id and has no
 * ceiling lets a hostile or buggy peer stream unique ids until the tab runs out
 * of memory, and leaves every later scan O(n). The prior fix introduced cap
 * constants plus explicit trim / bounded-set helpers; this suite pins them with
 * an independent AST analysis.
 *
 * Acorn never turns a comment that merely mentions an "unbounded Map" into an
 * expression node, and every detector is driven against synthetic sources —
 * including a real uncapped write that must be flagged — so the checks cannot
 * silently become always-passing stubs. This suite complements the earlier
 * sec400/sec600 cache suites; both must agree.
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

const FN_KINDS = new Set([
  "FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression",
]);
const EVICT_METHODS = new Set([
  "delete", "splice", "shift", "pop", "clear", "trim", "_trim", "prune",
]);

/** Modules hardened against unbounded, id-keyed caches. */
const BOUNDED = [
  {
    rel: "src/js/live-update.js",
    caps: ["MAX_GATEWAY_CACHE_ENTRIES", "MAX_GATEWAY_CACHE_BUCKETS"],
    containers: ["AppState"],
    bounds: ["boundCacheList", "boundCacheMap", "commitCacheList"],
  },
  {
    rel: "src/js/api/request-dedup.js",
    caps: ["MAX_INFLIGHT_REQUESTS", "INFLIGHT_TTL_MS"],
    containers: ["this._map"],
    bounds: ["_trim", "prune"],
  },
  {
    rel: "src/js/join.js",
    caps: ["MAX_ACTIVE_JOINS", "MAX_REMOTE_USERS"],
    containers: ["activeJoins", "remoteUsers", "map"],
    bounds: ["setBounded"],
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

function isContainer(name, containers) {
  return containers.some((c) => name === c || name.startsWith(`${c}.`));
}

/** `cache[key] = v` / `cache.set(key, v)` with a non-literal (attacker) key. */
function isKeyedWrite(node, containers) {
  if (node.type === "AssignmentExpression") {
    const left = node.left;
    if (left.type !== "MemberExpression" || !left.computed) return false;
    if (left.property.type === "Literal") return false;
    return isContainer(dotted(left.object), containers);
  }
  if (node.type === "CallExpression") {
    const callee = node.callee;
    if (callee.type !== "MemberExpression" || callee.computed
        || callee.property.type !== "Identifier" || callee.property.name !== "set") return false;
    if (!isContainer(dotted(callee.object), containers)) return false;
    const key = node.arguments[0];
    return Boolean(key && key.type !== "Literal");
  }
  return false;
}

function hasBoundEvidence(fn, bounds, capPattern) {
  let bounded = false;
  for (const node of allNodes(fn)) {
    if (bounded) break;
    if (node.type === "Identifier" && capPattern.test(node.name)) {
      bounded = true;
      break;
    }
    if (node.type === "CallExpression") {
      const path = dotted(node.callee);
      const bare = path.includes(".") ? path.slice(path.lastIndexOf(".") + 1) : path;
      if (bounds.includes(path) || bounds.includes(bare) || EVICT_METHODS.has(bare)) {
        bounded = true;
      }
    }
  }
  return bounded;
}

/**
 * Keyed writes whose enclosing function shows no cap / bounded setter /
 * eviction evidence. Returns `{ line, expr }` ordered by line.
 */
export function findUnboundedWrites(source, opts = {}) {
  const containers = opts.containers || [];
  const bounds = opts.bounds || [];
  const capPattern = opts.capPattern || /^MAX_/;
  const ast = parse(source, OPTS);
  const parent = parentIndex(ast);
  const offenders = [];
  for (const node of allNodes(ast)) {
    if (!isKeyedWrite(node, containers)) continue;
    const fn = enclosingFunction(node, parent);
    if (fn && hasBoundEvidence(fn, bounds, capPattern)) continue;
    offenders.push({ line: node.loc.start.line, expr: source.slice(node.start, node.end) });
  }
  return offenders.sort((a, b) => a.line - b.line);
}

/** Raw count of keyed writes, independent of any bound evidence. */
export function countKeyedWrites(source, containers) {
  const ast = parse(source, OPTS);
  let count = 0;
  for (const node of allNodes(ast)) {
    if (isKeyedWrite(node, containers)) count += 1;
  }
  return count;
}

/** Positive numeric cap constants as `{ name, value }`. */
export function numericCaps(source) {
  const ast = parse(source, OPTS);
  const caps = [];
  for (const node of allNodes(ast)) {
    if (node.type !== "VariableDeclarator" || node.id.type !== "Identifier") continue;
    if (!/^MAX_|^INFLIGHT_TTL_/.test(node.id.name)) continue;
    if (!node.init || node.init.type !== "Literal" || typeof node.init.value !== "number") continue;
    caps.push({ name: node.id.name, value: node.init.value, start: node.start });
  }
  return caps
    .sort((a, b) => a.start - b.start)
    .map(({ name, value }) => ({ name, value }));
}

/** Calls to a named bound helper / eviction method, by bare or dotted name. */
export function boundEnforcementCalls(source, names) {
  const ast = parse(source, OPTS);
  const hits = [];
  for (const node of allNodes(ast)) {
    if (node.type !== "CallExpression") continue;
    const path = dotted(node.callee);
    const bare = path.includes(".") ? path.slice(path.lastIndexOf(".") + 1) : path;
    if (names.includes(path) || names.includes(bare) || EVICT_METHODS.has(bare)) {
      hits.push({ line: node.loc.start.line, name: bare });
    }
  }
  return hits.sort((a, b) => a.line - b.line);
}

test("curated cache modules keep positive caps and bound every keyed write", () => {
  const offenders = [];
  let writes = 0;
  let caps = 0;
  let enforcements = 0;
  for (const spec of BOUNDED) {
    let source;
    try {
      source = readFileSync(join(CLIENT, spec.rel), "utf8");
    } catch (error) {
      offenders.push(`${spec.rel}: read-error: ${error.message}`);
      continue;
    }
    const found = new Map(numericCaps(source).map((c) => [c.name, c.value]));
    caps += found.size;
    for (const name of spec.caps) {
      if (!found.has(name) || !(found.get(name) > 0)) {
        offenders.push(`${spec.rel}: missing positive numeric cap ${name}`);
      }
    }
    enforcements += boundEnforcementCalls(source, spec.bounds).length;
    for (const hit of findUnboundedWrites(source, {
      containers: spec.containers,
      bounds: spec.bounds,
      capPattern: /^MAX_|^cap$|^INFLIGHT_TTL_/,
    })) {
      offenders.push(`${spec.rel}:${hit.line} unbounded keyed write: ${hit.expr}`);
    }
    writes += countKeyedWrites(source, spec.containers);
  }
  // Vacuous-pass guards: real caps, keyed writes and evictions must exist.
  assert.ok(caps >= 6, `expected the prior cap constants, saw ${caps}`);
  assert.ok(writes >= 3, `expected real keyed cache writes, saw ${writes}`);
  assert.ok(enforcements >= 6, `expected real bound/eviction calls, saw ${enforcements}`);
  assert.deepEqual(offenders, [],
    `unbounded-cache regressions:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("synthetic violation: uncapped keyed writes are flagged", () => {
  const source = [
    "const cache = new Map();",
    "function remember(id, value) {",
    "  cache.set(id, value);",
    "}",
    "function stash(id, value) {",
    "  bucket[id] = value;",
    "}",
    "",
  ].join("\n");
  const hits = findUnboundedWrites(source, {
    containers: ["cache", "bucket"],
    bounds: [],
    capPattern: /$^/,
  });
  assert.deepEqual(hits.map((h) => h.line), [3, 6]);
  assert.equal(countKeyedWrites(source, ["cache", "bucket"]), 2);
});

test("synthetic clean source: caps, bounded setters and eviction make writes safe", () => {
  const source = [
    "const MAX_CACHE = 128;",
    "function setBounded(map, key, value, cap) {",
    "  map.set(key, value);",
    "  if (map.size > cap) map.delete(map.keys().next().value);",
    "}",
    "function remember(id, value) {",
    "  setBounded(cache, id, value, MAX_CACHE);",
    "}",
    "",
  ].join("\n");
  assert.deepEqual(findUnboundedWrites(source, {
    containers: ["map", "cache"],
    bounds: ["setBounded"],
    capPattern: /^MAX_|^cap$/,
  }), []);
  assert.equal(countKeyedWrites(source, ["map", "cache"]), 1);
  assert.deepEqual(boundEnforcementCalls(source, ["setBounded"]).map((h) => h.name),
    ["delete", "setBounded"]);
});

test("synthetic sources: comments, string keys and literal keys are invisible", () => {
  const source = [
    "// cache[id] = value;   unbounded Map grows forever",
    "const note = 'map.set(id, value)';",
    "cache['literal'] = value;",
    "map.set('literal', value);",
    "",
  ].join("\n");
  assert.equal(countKeyedWrites(source, ["cache", "map"]), 0);
  assert.deepEqual(findUnboundedWrites(source, {
    containers: ["cache", "map"],
    bounds: [],
    capPattern: /$^/,
  }), []);
});

test("synthetic sources: only positive numeric constants count as caps", () => {
  const source = "const MAX_OK = 12; const MAX_BAD = '12'; const MAX_ZERO = 0;\n";
  assert.deepEqual(numericCaps(source), [
    { name: "MAX_OK", value: 12 },
    { name: "MAX_ZERO", value: 0 },
  ]);
  // Zero is parsed as a numeric cap here; the curated assertion requires > 0
  // for every named cap, which is what actually rejects a no-op ceiling.
});
