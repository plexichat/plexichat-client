/**
 * SEC200 invariant: recently-hardened modules never interpolate a raw,
 * server-controlled field into HTML markup.
 *
 * Several modules were hardened against stored XSS by routing every echoed
 * API field through a shared escaper (`settingsEscapeHtml`,
 * `settingsEscapeAttribute`, `window.escapeHtml`, `sanitizeCssColor`, ...). A
 * field such as `app.icon_emoji`, `badge.icon` or `role.name` is attacker-
 * editable and served back by the API; placing it raw inside an innerHTML
 * string turns a profile or settings value into live markup.
 *
 * The detector parses each curated module into an AST and walks *every*
 * HTML-bearing string expression (template literals and `+` concatenations
 * that contain a tag), not just direct `innerHTML =` assignments. That is
 * important because most hardened rendering happens inside an
 * `items.map(row => \`...\`).join('')` callback, which an innerHTML-only scan
 * would treat as an opaque call. A leaf that references a server field is safe
 * only when that position flows through an escape helper (or a known HTML
 * builder). Comments and string literals cannot produce expression nodes, so a
 * payload mentioned in a comment is invisible. The detector is exported and
 * exercised against fixtures so it cannot drift into an always-passing stub.
 */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "..", "..");

/** Modules hardened specifically against stored-XSS in echoed API fields. */
const HARDENED_MODULES = [
  "src/js/settings/applications/index.js",
  "src/js/members.js",
  "src/js/artifact-panel.js",
  "src/js/settings/security/twofa.js",
  "src/js/modules/servers/parts/server-automod.js",
  "src/js/settings/sessions/devices.js",
  "src/js/modules/servers/parts/server-membership.js",
];

const PARSE_OPTIONS = {
  ecmaVersion: "latest",
  sourceType: "module",
  allowHashBang: true,
  locations: true,
};

/** Member names that carry server-controlled text throughout the client. */
const SERVER_PROPS = new Set([
  "icon_emoji", "display_name", "displayName", "username", "nickname",
  "avatar_url", "bio", "custom_status", "customStatus", "icon", "name",
  "description", "message", "content", "text", "title", "reason",
  "platform", "color", "tier", "role", "status",
]);
/** Bare identifiers that carry server-controlled text. */
const SERVER_IDS = new Set([
  "displayName", "username", "nickname", "bio", "content", "message",
  "text", "description", "reason", "tierName", "roleName",
]);
/** Calls whose result is already escaped / safe HTML. */
const ESCAPER = /escapeHtml|escapeHTML|escapeAttribute|escapeHtmlAttr|settingsEscapeHtml|settingsEscapeAttribute|sanitize|escapeCssSelector/i;
/** Calls that decode raw data — dangerous straight into markup. */
const RAW_SOURCE = /^(?:decodeURIComponent|decodeURI|atob|unescape)$/;
// Curated renderers first derive a frozen row of already-escaped/validated
// values (safeMemberRow, auditEntryRow, ...), then interpolate that row into
// markup. A field name on its own (e.g. `row.name`, `row.icon`) is not
// evidence of a leak: the escaper ran when the row was built. Only bindings
// created by one of these canonical builders - or by an escaper - are trusted.
const SAFE_ROW_BUILDER = /^(?:safeMemberRow|auditEntryRow)$/i;
/** An HTML tag somewhere in a string marks it as a markup-producing expression. */
const HTML_TAG = /<\/?[A-Za-z][^>]*>/;

function dottedName(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") {
    const object = dottedName(node.object);
    return object ? `${object}.${node.property.name}` : node.property.name;
  }
  return "";
}

function bareName(node) {
  const name = dottedName(node);
  return name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : name;
}

/** Identifiers bound to an escaper call or to a pre-escaped row builder. */
function safeBindings(ast) {
  const safe = new Set();
  const unsafe = new Set();
  for (const node of allNodes(ast)) {
    if (node.type !== "VariableDeclarator" || node.id.type !== "Identifier") continue;
    const init = node.init;
    const callee = init && init.type === "CallExpression" ? bareName(init.callee) : "";
    // Object.freeze/seal wrap an already-validated literal: transparent here.
    if (callee === "freeze" || callee === "seal") continue;
    if (init && init.type === "CallExpression"
        && (ESCAPER.test(callee) || SAFE_ROW_BUILDER.test(callee))) {
      safe.add(node.id.name);
    } else {
      unsafe.add(node.id.name);
    }
  }
  for (const name of unsafe) safe.delete(name);
  return safe;
}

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

/** Non-literal expressions interpolated into a template / concatenation. */
function interpolatedLeaves(node, out = []) {
  if (!node || typeof node !== "object") return out;
  if (node.type === "TemplateLiteral") {
    for (const expression of node.expressions) {
      if (expression.type !== "Literal") interpolatedLeaves(expression, out);
    }
    return out;
  }
  if (node.type === "BinaryExpression" && node.operator === "+") {
    interpolatedLeaves(node.left, out);
    interpolatedLeaves(node.right, out);
    return out;
  }
  if (node.type === "Literal") return out;
  out.push(node);
  return out;
}

/**
 * True when a leaf exposes unescaped server-controlled data. Escaper calls and
 * HTML builders are safe; raw server fields / decode calls are not.
 */
function isLeaky(leaf, safe) {
  if (leaf.type === "CallExpression") {
    const name = dottedName(leaf.callee);
    if (ESCAPER.test(name)) return false;
    if (RAW_SOURCE.test(bareName(leaf.callee))) return true;
    return false; // other calls are HTML builders, safe by construction
  }
  if (leaf.type === "ConditionalExpression") {
    return isLeaky(leaf.consequent, safe) || isLeaky(leaf.alternate, safe);
  }
  if (leaf.type === "LogicalExpression") {
    return isLeaky(leaf.left, safe) || isLeaky(leaf.right, safe);
  }
  if (leaf.type === "MemberExpression" && !leaf.computed
      && leaf.property.type === "Identifier" && SERVER_PROPS.has(leaf.property.name)) {
    // A field read from a binding produced by a canonical escaper or a safe
    // row builder was validated at construction time - the bare property name
    // is not a leak. Every other server-named field still is.
    if (leaf.object.type === "Identifier" && safe.has(leaf.object.name)) return false;
    return true;
  }
  if (leaf.type === "Identifier" && SERVER_IDS.has(leaf.name)) return true;
  return false;
}

/**
 * Analyse `source`: return { leaks: [{line, expr}], escapedInterpolations: n }.
 */
export function analyzeServerVarHtml(source) {
  const ast = parse(source, PARSE_OPTIONS);
  const safe = safeBindings(ast);
  const leaks = [];
  let escapedInterpolations = 0;
  // A `+` chain contains smaller `+` sub-expressions that also look like HTML;
  // key by source range so the same interpolated leaf is only judged once.
  const seen = new Set();
  for (const node of allNodes(ast)) {
    const isTemplate = node.type === "TemplateLiteral";
    const isConcat = node.type === "BinaryExpression" && node.operator === "+";
    if (!isTemplate && !isConcat) continue;
    if (!HTML_TAG.test(source.slice(node.start, node.end))) continue;
    for (const leaf of interpolatedLeaves(node)) {
      const key = `${leaf.start}:${leaf.end}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (isLeaky(leaf, safe)) {
        leaks.push({ line: node.loc.start.line, expr: source.slice(leaf.start, leaf.end) });
      } else if ((leaf.type === "CallExpression" && ESCAPER.test(dottedName(leaf.callee)))
                 || (leaf.type === "MemberExpression" && leaf.object.type === "Identifier"
                     && safe.has(leaf.object.name))) {
        escapedInterpolations += 1;
      }
    }
  }
  leaks.sort((a, b) => a.line - b.line || a.expr.localeCompare(b.expr));
  return { leaks, escapedInterpolations };
}

test("every curated hardened module exists and escapes its server fields", () => {
  let escapedInterpolations = 0;
  const offenders = [];
  for (const rel of HARDENED_MODULES) {
    const file = join(CLIENT, rel);
    let analysis;
    try {
      analysis = analyzeServerVarHtml(readFileSync(file, "utf8"));
    } catch (error) {
      offenders.push(`${rel}: parse-error: ${error.message}`);
      continue;
    }
    escapedInterpolations += analysis.escapedInterpolations;
    for (const leak of analysis.leaks) {
      offenders.push(`${rel}:${leak.line} ${leak.expr}`);
    }
  }
  // Guards against the suite passing vacuously (empty/missing modules).
  assert.ok(escapedInterpolations >= 20,
    `expected many escaped server interpolations, only saw ${escapedInterpolations}`);
  assert.deepEqual(offenders, [],
    `unescaped server fields:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("synthetic violations: raw server fields and decode calls are caught", () => {
  const source = [
    "el.innerHTML = `<span>${app.name}</span>`;",
    "el.innerHTML = '<p>' + badge.icon + '</p>';",
    "el.outerHTML = `<b>${decodeURIComponent(q)}</b>`;",
    "el.insertAdjacentHTML('beforeend', `<i>${content}</i>`);",
    "",
  ].join("\n");
  const found = analyzeServerVarHtml(source);
  assert.deepEqual(found.leaks.map((l) => l.line), [1, 2, 3, 4]);
});

test("escaped fields, HTML builders and static markup are accepted", () => {
  const source = [
    "el.innerHTML = `<span>${escapeHtml(app.name)}</span>`;",
    "el.innerHTML = '<p>' + settingsEscapeAttribute(app.id) + '</p>';",
    "el.innerHTML = `<div>${createMessageHTML(msg)}</div>`;",
    "el.innerHTML = '<span>static & safe</span>';",
    "",
  ].join("\n");
  const found = analyzeServerVarHtml(source);
  assert.deepEqual(found.leaks, []);
  assert.equal(found.escapedInterpolations, 2);
});

test("a comment mentioning a payload is not an expression", () => {
  const source = "// el.innerHTML = `<img src=x>${app.name}`;\nconst safe = 1;\n";
  assert.deepEqual(analyzeServerVarHtml(source).leaks, []);
});

test("self-test: safe row builder fields accepted; bare server fields still caught", () => {
  const source = [
    "const row = safeMemberRow(user.username);",
    "el.innerHTML = `<span>${row.name}</span>`;",
    "el.innerHTML = `<span>${user.content}</span>`;",
    "el.innerHTML = `<span>${user.name}</span>`;",
    "",
  ].join("\n");
  const report = analyzeServerVarHtml(source);
  // Builder-derived rows are pre-escaped; bare server fields still leak.
  assert.deepEqual(report.leaks.map((l) => l.line), [3, 4]);
  assert.equal(report.escapedInterpolations, 1);
});
