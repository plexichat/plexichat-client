/**
 * SEC500 invariant (config-derived server URLs): every runtime-config or
 * stored server address that can seed an API base, a credentialed fetch or a
 * navigation must first pass a complete server-URL validator, and that
 * validator must reject all five bypass classes — non-web schemes, embedded
 * credentials, control characters, protocol-relative / backslash authorities
 * and a missing host. The prior fixes added the same gate to config-bootstrap,
 * app/boot-config, login and the standalone reset/forgot-password pages; a
 * later refactor that re-reads the raw `PLEXICHAT_CONFIG.serverUrl` without it
 * would hand the login password / reset token to an attacker origin.
 *
 * This suite is deliberately different from sec100b_fetch_navigation_safety:
 * that one checks fetch/navigation sinks inside the api/entry layer, while
 * this one checks the *config sources* and the structural completeness of the
 * validators themselves. Both checks are acorn based (comments and strings are
 * invisible) and exported for synthetic-violation self-tests.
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

/** Modules that resolve the server address before it becomes a URL target. */
const MODULES = [
  {
    rel: "src/js/config-bootstrap.js",
    validators: ["_pcIsValidServerUrl"],
  },
  {
    rel: "src/js/app/boot-config.js",
    validators: ["isValidBootServerUrl"],
  },
  {
    rel: "src/js/login.js",
    validators: ["isValidServerAddress"],
  },
  {
    rel: "src/js/reset-password-page.js",
    validators: ["isValidServerUrl"],
  },
  {
    rel: "src/js/forgot-password-page.js",
    validators: ["isValidServerUrl"],
  },
  {
    rel: "public/js/reset-password-page.js",
    validators: ["isValidServerUrl"],
  },
];

/** All five guards a server-address validator must implement. */
const GUARDS = ["scheme", "host", "credentials", "controlChars", "authority"];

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

function bareName(node) {
  const name = dottedName(node);
  return name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : name;
}

function functionDefs(ast, names) {
  const defs = [];
  for (const node of allNodes(ast)) {
    if (node.type === "FunctionDeclaration" && node.id && names.includes(node.id.name)) {
      defs.push({ name: node.id.name, node, line: node.loc.start.line });
    } else if (node.type === "VariableDeclarator" && node.id.type === "Identifier"
        && names.includes(node.id.name) && node.init && FN_KINDS.has(node.init.type)) {
      defs.push({ name: node.id.name, node: node.init, line: node.loc.start.line });
    }
  }
  return defs.sort((a, b) => a.line - b.line);
}

/**
 * Audit the named server-URL validators. A validator is "complete" only when
 * it parses with `new URL()` and enforces every guard in GUARDS.
 */
export function auditServerUrlValidators(source, opts = {}) {
  const names = opts.validators || [];
  const ast = parse(source, OPTS);
  const results = [];
  for (const def of functionDefs(ast, names)) {
    const guards = {
      scheme: false,
      host: false,
      credentials: false,
      controlChars: false,
      authority: false,
      parses: false,
    };
    const numbers = new Set();
    for (const node of allNodes(def.node)) {
      if (node.type === "Literal" && typeof node.value === "string") {
        if (node.value === "http:" || node.value === "https:") guards.scheme = true;
      }
      if (node.type === "Literal" && typeof node.value === "number") {
        numbers.add(node.value);
      }
      if (node.type === "MemberExpression" && !node.computed
          && node.property.type === "Identifier") {
        if (node.property.name === "hostname") guards.host = true;
        if (node.property.name === "username" || node.property.name === "password") {
          guards.credentials = true;
        }
      }
      if ((node.type === "CallExpression" || node.type === "NewExpression")
          && bareName(node.callee) === "URL") {
        guards.parses = true;
      }
      if (node.type === "Literal" && node.regex
          && /\{2\}/.test(node.regex.pattern) && node.regex.pattern.includes("\\")) {
        guards.authority = true;
      }
    }
    if (numbers.has(0x20) && numbers.has(0x7f)) guards.controlChars = true;
    results.push({
      name: def.name,
      line: def.line,
      guards,
      complete: GUARDS.every((g) => guards[g]) && guards.parses,
    });
  }
  return results;
}

/**
 * Reads of the injected config server URL or of the validated default global
 * (`cfg.serverUrl` aliases included), in source order.
 */
export function configServerUrlReads(source) {
  const ast = parse(source, OPTS);
  const aliases = new Set();
  for (const node of allNodes(ast)) {
    if (node.type !== "VariableDeclarator" || node.id.type !== "Identifier") continue;
    if (allNodes(node.init || {}).some((child) => {
      const name = dottedName(child);
      return name === "PLEXICHAT_CONFIG" || name.endsWith(".PLEXICHAT_CONFIG");
    })) {
      aliases.add(node.id.name);
    }
  }
  const reads = [];
  for (const node of allNodes(ast)) {
    if (node.type !== "MemberExpression" || node.computed
        || node.property.type !== "Identifier") continue;
    const owner = dottedName(node.object);
    const isServerUrl = node.property.name === "serverUrl"
      && (owner === "PLEXICHAT_CONFIG" || owner.endsWith(".PLEXICHAT_CONFIG")
        || aliases.has(owner));
    const isDefault = node.property.name === "PLEXICHAT_DEFAULT_SERVER" && owner !== "";
    if (isServerUrl || isDefault) reads.push(node);
  }
  return reads.map((node) => ({ line: node.loc.start.line, name: dottedName(node) }))
    .sort((a, b) => a.line - b.line);
}

function subtreeHasValidator(node, validators) {
  return allNodes(node).some((child) => child.type === "CallExpression"
    && validators.has(bareName(child.callee)));
}

/**
 * Config reads that are not gated by a validator: neither passed directly to
 * one, nor resolved inside a conditional/logical gate that calls one, nor
 * handled by an enclosing function that calls one.
 */
export function findUnguardedConfigReads(source, opts = {}) {
  const validators = new Set(opts.validators || []);
  const ast = parse(source, OPTS);
  const parent = parentIndex(ast);
  const aliases = new Set();
  for (const node of allNodes(ast)) {
    if (node.type !== "VariableDeclarator" || node.id.type !== "Identifier") continue;
    if (allNodes(node.init || {}).some((child) => {
      const name = dottedName(child);
      return name === "PLEXICHAT_CONFIG" || name.endsWith(".PLEXICHAT_CONFIG");
    })) {
      aliases.add(node.id.name);
    }
  }
  const offenders = [];
  for (const node of allNodes(ast)) {
    if (node.type !== "MemberExpression" || node.computed
        || node.property.type !== "Identifier") continue;
    const owner = dottedName(node.object);
    const isServerUrl = node.property.name === "serverUrl"
      && (owner === "PLEXICHAT_CONFIG" || owner.endsWith(".PLEXICHAT_CONFIG")
        || aliases.has(owner));
    const isDefault = node.property.name === "PLEXICHAT_DEFAULT_SERVER" && owner !== "";
    if (!isServerUrl && !isDefault) continue;
    let guarded = false;
    let cursor = node;
    while (parent.has(cursor)) {
      const ancestor = parent.get(cursor);
      if (ancestor.type === "CallExpression" && validators.has(bareName(ancestor.callee))) {
        guarded = true;
        break;
      }
      if (["ConditionalExpression", "LogicalExpression", "IfStatement"].includes(ancestor.type)
          && subtreeHasValidator(ancestor, validators)) {
        guarded = true;
        break;
      }
      if (FN_KINDS.has(ancestor.type) && subtreeHasValidator(ancestor.body, validators)) {
        guarded = true;
        break;
      }
      cursor = ancestor;
    }
    if (!guarded) {
      offenders.push({
        line: node.loc.start.line,
        name: dottedName(node),
      });
    }
  }
  return offenders.sort((a, b) => a.line - b.line);
}

test("config-derived server addresses are validated by complete gates", () => {
  const offenders = [];
  let validatorCount = 0;
  let readCount = 0;
  for (const spec of MODULES) {
    const source = readFileSync(join(CLIENT, spec.rel), "utf8");
    const audits = auditServerUrlValidators(source, spec);
    validatorCount += audits.length;
    readCount += configServerUrlReads(source).length;
    if (audits.length === 0) offenders.push(`${spec.rel}: missing server-URL validator`);
    for (const audit of audits) {
      if (!audit.complete) {
        const missing = GUARDS.filter((g) => !audit.guards[g]);
        if (!audit.guards.parses) missing.push("new URL");
        offenders.push(`${spec.rel}:${audit.line} ${audit.name} missing: ${missing.join(", ")}`);
      }
    }
    for (const hit of findUnguardedConfigReads(source, spec)) {
      offenders.push(`${spec.rel}:${hit.line} raw config read ${hit.name}`);
    }
  }
  // Vacuous-pass guards: real gates and real config reads must be present.
  assert.ok(validatorCount >= 6, `expected six validators, saw ${validatorCount}`);
  assert.ok(readCount >= 6, `expected config reads to gate, saw ${readCount}`);
  assert.deepEqual(offenders, [],
    `unguarded config URLs:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("self-test: a raw config read reaching a sink is flagged", () => {
  const source = [
    "const cfg = window.PLEXICHAT_CONFIG || {};",
    "export function boot() {",
    "  fetch(window.PLEXICHAT_CONFIG.serverUrl);",
    "  const x = cfg.serverUrl;",
    "  return x;",
    "}",
    "",
  ].join("\n");
  const hits = findUnguardedConfigReads(source, { validators: ["isValidServerUrl"] });
  assert.deepEqual(hits.map((h) => h.line), [3, 4]);
  assert.equal(configServerUrlReads(source).length, 2);
});

test("self-test: direct, gated and function-scoped reads are accepted", () => {
  const source = [
    "const cfg = window.PLEXICHAT_CONFIG || {};",
    "function isValidServerUrl(v) { return typeof v === 'string'; }",
    "const direct = isValidServerUrl(cfg.serverUrl) ? cfg.serverUrl : '';",
    "function resolve() {",
    "  const candidates = [cfg.serverUrl, window.PLEXICHAT_DEFAULT_SERVER];",
    "  if (isValidServerUrl(candidates[0])) return candidates[0];",
    "  return '';",
    "}",
    "",
  ].join("\n");
  assert.deepEqual(findUnguardedConfigReads(source, {
    validators: ["isValidServerUrl"],
  }), []);
  assert.equal(configServerUrlReads(source).length, 4);
});

test("self-test: a validator missing a guard is flagged, a complete one is not", () => {
  const complete = [
    "function isValidServerUrl(value) {",
    "  var candidate = value.trim();",
    "  if (!candidate || /^[\\\\/]{2}/.test(candidate)) return false;",
    "  for (var i = 0; i < candidate.length; i += 1) {",
    "    if (candidate.charCodeAt(i) < 0x20 || candidate.charCodeAt(i) === 0x7f) return false;",
    "  }",
    "  var parsed = new URL(candidate);",
    "  return (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&",
    "    !!parsed.hostname && !parsed.username && !parsed.password;",
    "}",
    "",
  ].join("\n");
  const audits = auditServerUrlValidators(complete, { validators: ["isValidServerUrl"] });
  assert.equal(audits.length, 1);
  assert.equal(audits[0].complete, true);

  const weakened = complete.replace("&& !parsed.username && !parsed.password", "");
  const weak = auditServerUrlValidators(weakened, { validators: ["isValidServerUrl"] })[0];
  assert.equal(weak.complete, false);
  assert.deepEqual(GUARDS.filter((g) => !weak.guards[g]), ["credentials"]);

  const noUrl = "function isValidServerUrl(v) { return v === 'https://ok'; }\n";
  const stub = auditServerUrlValidators(noUrl, { validators: ["isValidServerUrl"] })[0];
  assert.equal(stub.complete, false);
  assert.equal(stub.guards.parses, false);
});

test("self-test: validator calls in comments and strings are invisible", () => {
  const source = [
    "// fetch(PLEXICHAT_CONFIG.serverUrl) must call isValidServerUrl first",
    "const text = 'isValidServerUrl(cfg.serverUrl)';",
    "",
  ].join("\n");
  assert.deepEqual(configServerUrlReads(source), []);
  assert.deepEqual(findUnguardedConfigReads(source, {
    validators: ["isValidServerUrl"],
  }), []);
  assert.deepEqual(auditServerUrlValidators(source, {
    validators: ["isValidServerUrl"],
  }), []);
});
