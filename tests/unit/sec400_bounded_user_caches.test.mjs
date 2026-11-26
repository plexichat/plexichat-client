/**
 * SEC400 invariant (bounded caches): the modules that cache data under
 * user/server-controlled ids must keep explicit numeric caps and route keyed
 * writes through a bounded setter / eviction path. An unbounded `Map` or `{}`
 * whose key comes from a gateway frame or API id lets a hostile or buggy peer
 * stream unique ids until the tab runs out of memory, and leaves every later
 * scan O(n).
 *
 * The prior fixes (commits a36cdbfc, c0bbc298, 1023085e) added caps and
 * bounded setters to `live-update.js`, `api/request-dedup.js` and `join.js`.
 * This suite locks those properties in with an AST analyser (acorn) rather
 * than a regex over the source text. Comments that merely mention an
 * "unbounded Map" never become expression nodes and are invisible. The
 * analyser is exported and driven against fixtures so it cannot drift into an
 * always-passing stub.
 */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "..", "..");

/** Modules hardened against unbounded, id-keyed caches. */
const BOUNDED_MODULES = [
  {
    rel: "src/js/live-update.js",
    caps: ["MAX_GATEWAY_CACHE_ENTRIES", "MAX_GATEWAY_CACHE_BUCKETS"],
    containers: ["AppState"],
    boundNames: ["boundCacheList", "boundCacheMap", "commitCacheList"],
  },
  {
    rel: "src/js/api/request-dedup.js",
    caps: ["MAX_INFLIGHT_REQUESTS", "INFLIGHT_TTL_MS"],
    containers: ["this._map"],
    boundNames: ["_trim", "prune"],
  },
  {
    rel: "src/js/join.js",
    caps: ["MAX_ACTIVE_JOINS", "MAX_REMOTE_USERS"],
    containers: ["activeJoins", "remoteUsers", "map"],
    boundNames: ["setBounded"],
  },
];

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

function containerMatch(name, containers) {
  return containers.some((c) => name === c || name.startsWith(`${c}.`));
}

function isKeyedWrite(node, containers) {
  // `cache[key] = value` with a non-literal (i.e. user-controlled) key.
  if (node.type === "AssignmentExpression") {
    const left = node.left;
    if (left.type !== "MemberExpression" || !left.computed) return false;
    if (left.property.type === "Literal") return false;
    return containerMatch(dotted(left.object), containers);
  }
  // `cache.set(key, value)` with a non-literal key.
  if (node.type === "CallExpression") {
    const callee = node.callee;
    if (callee.type !== "MemberExpression" || callee.computed
        || callee.property.type !== "Identifier" || callee.property.name !== "set") return false;
    if (!containerMatch(dotted(callee.object), containers)) return false;
    const key = node.arguments[0];
    return Boolean(key && key.type !== "Literal");
  }
  return false;
}

function hasBoundEvidence(fn, boundNames, capPattern) {
  for (const node of allNodes(fn)) {
    if (node.type === "Identifier" && capPattern.test(node.name)) return true;
    if (node.type === "CallExpression") {
      const name = dotted(node.callee);
      if (boundNames.includes(name)) return true;
      const bare = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : name;
      if (EVICT_METHODS.has(bare)) return true;
    }
  }
  return false;
}

/**
 * Find keyed cache writes whose enclosing function has no cap / bound / evict
 * evidence. Returns `{ line, expr }` entries ordered by line.
 *
 * @param {string} source
 * @param {{containers?: string[], boundNames?: string[], capPattern?: RegExp}} [opts]
 */
export function findUnboundedKeyedWrites(source, opts = {}) {
  const containers = opts.containers || [];
  const boundNames = opts.boundNames || [];
  const capPattern = opts.capPattern || /^MAX_/;
  const ast = parse(source, OPTS);
  const parent = parentIndex(ast);
  const offenders = [];
  for (const node of parent.keys()) {
    if (!isKeyedWrite(node, containers)) continue;
    const fn = enclosingFunction(node, parent);
    if (fn && hasBoundEvidence(fn, boundNames, capPattern)) continue;
    offenders.push({ line: node.loc.start.line, expr: source.slice(node.start, node.end) });
  }
  return offenders.sort((a, b) => a.line - b.line);
}

/** Raw count of keyed cache writes, independent of any bound evidence. */
export function countKeyedWrites(source, containers) {
  const ast = parse(source, OPTS);
  let count = 0;
  for (const node of allNodes(ast)) {
    if (isKeyedWrite(node, containers)) count += 1;
  }
  return count;
}

/** Numeric `MAX_*`-style constants as `{ name, value }`. */
export function findNumericCaps(source) {
  const ast = parse(source, OPTS);
  const caps = [];
  for (const node of allNodes(ast)) {
    if (node.type !== "VariableDeclarator" || node.id.type !== "Identifier") continue;
    if (!/^MAX_|^INFLIGHT_TTL_/.test(node.id.name)) continue;
    if (!node.init || node.init.type !== "Literal" || typeof node.init.value !== "number") continue;
    caps.push({ name: node.id.name, value: node.init.value });
  }
  return caps;
}

test("curated cache modules keep numeric caps and bound every keyed write", () => {
  const offenders = [];
  let writeCount = 0;
  let capCount = 0;
  for (const spec of BOUNDED_MODULES) {
    let source;
    try {
      source = readFileSync(join(CLIENT, spec.rel), "utf8");
    } catch (error) {
      offenders.push(`${spec.rel}: read-error: ${error.message}`);
      continue;
    }
    const caps = findNumericCaps(source);
    capCount += caps.length;
    const byName = new Map(caps.map((c) => [c.name, c.value]));
    for (const name of spec.caps) {
      if (!byName.has(name) || !(byName.get(name) > 0)) {
        offenders.push(`${spec.rel}: missing positive numeric cap ${name}`);
      }
    }
    for (const hit of findUnboundedKeyedWrites(source, {
      containers: spec.containers,
      boundNames: spec.boundNames,
      capPattern: /^MAX_|^cap$|^INFLIGHT_TTL_/,
    })) {
      offenders.push(`${spec.rel}:${hit.line} unbounded keyed write: ${hit.expr}`);
    }
    writeCount += countKeyedWrites(source, spec.containers);
  }
  // Vacuous-pass guards: caps and keyed writes must actually be present.
  assert.ok(capCount >= 6, `expected the prior cap constants, saw ${capCount}`);
  assert.ok(writeCount >= 3, `expected real keyed cache writes, saw ${writeCount}`);
  assert.deepEqual(offenders, [],
    `unbounded-cache regressions:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("self-test: an uncapped keyed write is flagged", () => {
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
  const hits = findUnboundedKeyedWrites(source, {
    containers: ["cache", "bucket"],
    boundNames: [],
    capPattern: /$^/,
  });
  assert.deepEqual(hits.map((v) => v.line), [3, 6]);
});

test("self-test: cap constants, bounded setters and eviction make writes safe", () => {
  const capped = [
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
  assert.deepEqual(findUnboundedKeyedWrites(capped, {
    containers: ["map", "cache"],
    boundNames: ["setBounded"],
    capPattern: /^MAX_|^cap$/,
  }), []);
});

test("self-test: comments, string keys and literal keys are invisible", () => {
  const source = [
    "// cache[id] = value;   unbounded Map grows forever",
    "const note = 'map.set(id, value)';",
    "cache['literal'] = value;",
    "map.set('literal', value);",
    "",
  ].join("\n");
  assert.deepEqual(findUnboundedKeyedWrites(source, {
    containers: ["cache", "map"],
    boundNames: [],
    capPattern: /$^/,
  }), []);
});

test("self-test: only numeric constants count as caps", () => {
  const source = "const MAX_OK = 12; const MAX_BAD = '12';\n";
  assert.deepEqual(findNumericCaps(source), [{ name: "MAX_OK", value: 12 }]);
});
