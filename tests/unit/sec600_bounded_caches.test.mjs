/**
 * sec600 hardening invariant #2 — bounded user-keyed caches.
 *
 * A second, independent line of defence for the bounded-cache fixes: modules
 * that cache data under user / server / gateway-controlled ids must keep
 * positive numeric caps and route every keyed write through a bounded setter
 * or an eviction path. An unbounded `Map` / `{}` whose key comes from a gateway
 * frame or an API id lets a hostile or buggy peer stream unique ids until the
 * tab runs out of memory, and leaves every later scan O(n).
 *
 * The check is AST based (acorn): a comment that merely mentions an
 * "unbounded Map" never becomes an expression node. Each detector is exported
 * and driven against synthetic sources — including a genuine uncapped write
 * that must be flagged — so it cannot become an always-passing stub. This
 * suite complements (and must agree with) the earlier sec400 cache suite.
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
  walk(fn, (node) => {
    if (bounded) return;
    if (node.type === "Identifier" && capPattern.test(node.name)) {
      bounded = true;
      return;
    }
    if (node.type === "CallExpression") {
      const path = dotted(node.callee);
      const bare = path.includes(".") ? path.slice(path.lastIndexOf(".") + 1) : path;
      if (bounds.includes(path) || bounds.includes(bare) || EVICT_METHODS.has(bare)) {
        bounded = true;
      }
    }
  });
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
  for (const node of parent.keys()) {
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
  walk(ast, (node) => {
    if (isKeyedWrite(node, containers)) count += 1;
  });
  return count;
}

/** Numeric cap constants (`MAX_*` / `INFLIGHT_TTL_*`) as `{ name, value }`. */
export function numericCaps(source) {
  const ast = parse(source, OPTS);
  const caps = [];
  walk(ast, (node) => {
    if (node.type !== "VariableDeclarator" || node.id.type !== "Identifier") return;
    if (!/^MAX_|^INFLIGHT_TTL_/.test(node.id.name)) return;
    if (!node.init || node.init.type !== "Literal" || typeof node.init.value !== "number") return;
    caps.push({ name: node.id.name, value: node.init.value });
  });
  return caps;
}

test("curated cache modules keep positive caps and bound every keyed write", () => {
  const offenders = [];
  let writes = 0;
  let caps = 0;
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
    for (const hit of findUnboundedWrites(source, {
      containers: spec.containers,
      bounds: spec.bounds,
      capPattern: /^MAX_|^cap$|^INFLIGHT_TTL_/,
    })) {
      offenders.push(`${spec.rel}:${hit.line} unbounded keyed write: ${hit.expr}`);
    }
    writes += countKeyedWrites(source, spec.containers);
  }
  // Vacuous-pass guards: the real caps and keyed writes must actually exist.
  assert.ok(caps >= 6, `expected the prior cap constants, saw ${caps}`);
  assert.ok(writes >= 3, `expected real keyed cache writes, saw ${writes}`);
  assert.deepEqual(offenders, [],
    `unbounded-cache regressions:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("synthetic violation: an uncapped keyed write is flagged", () => {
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

test("synthetic sources: only numeric constants count as caps", () => {
  const source = "const MAX_OK = 12; const MAX_BAD = '12';\n";
  assert.deepEqual(numericCaps(source), [{ name: "MAX_OK", value: 12 }]);
});
