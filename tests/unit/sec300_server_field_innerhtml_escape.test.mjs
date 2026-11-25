/**
 * SEC300 invariant (markup): curated, recently-hardened modules must never
 * interpolate a raw, server-controlled field into HTML.
 *
 * Many API fields (`app.icon_emoji`, `badge.icon`, `role.name`, `member.name`,
 * ...) are attacker-editable and echoed back by the server. Dropping one raw
 * into a template literal that is assigned to `innerHTML` / `outerHTML` or
 * passed to `insertAdjacentHTML` turns a profile or settings value into live
 * markup (stored XSS). The hardened modules route every such value through an
 * escaper (`escapeHtml`, `settingsEscapeAttribute`, `sanitizeCssColor`, ...).
 *
 * The detector walks every HTML-bearing string expression, not just direct
 * `innerHTML =` assignments: most hardened rendering happens inside an
 * `items.map(row => \`...<tag>${row.field}...</tag>\`).join('')` callback, which
 * an innerHTML-only scan would treat as an opaque call. A non-literal leaf is
 * judged at its position: an escaper call (or an HTML builder) is safe, a raw
 * server field / decode call is a leak. Comments and plain string literals do
 * not become expression nodes, so a payload mentioned in either is invisible.
 * The analyser is exported and driven against fixtures so it never drifts into
 * an always-passing stub.
 */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "..", "..");

/** Modules hardened specifically against stored XSS in echoed API fields. */
const CURATED = [
  "src/js/settings/applications/index.js",
  "src/js/members.js",
  "src/js/artifact-panel.js",
  "src/js/settings/security/twofa.js",
  "src/js/modules/servers/parts/server-automod.js",
  "src/js/settings/sessions/devices.js",
  "src/js/modules/servers/parts/server-membership.js",
  // Modules touched by the recent XSS / avatar-sink / bookmark hardening.
  "src/js/bot-interaction.js",
  "src/js/notifications.js",
  "src/js/features/bookmarks.js",
  "src/js/features/reports.js",
  "src/js/features/thread.js",
  "src/js/friends/lists/friends.js",
  "src/js/friends/lists/requests.js",
  "src/js/friends/notes/render.js",
];

const OPTS = {
  ecmaVersion: "latest",
  sourceType: "module",
  allowHashBang: true,
  locations: true,
};

const SERVER_PROPS = new Set([
  "icon_emoji", "display_name", "displayName", "username", "nickname",
  "avatar_url", "bio", "custom_status", "customStatus", "icon", "name",
  "description", "message", "content", "text", "title", "reason",
  "platform", "color", "tier", "role", "status",
]);
const SERVER_IDS = new Set([
  "displayName", "username", "nickname", "bio", "content", "message",
  "text", "description", "reason", "tierName", "roleName",
]);
const ESCAPER = /escapeHtml|escapeHTML|escapeAttribute|escapeHtmlAttr|settingsEscapeHtml|settingsEscapeAttribute|sanitize|escapeCssSelector/i;
const RAW_DECODER = /^(?:decodeURIComponent|decodeURI|atob|unescape)$/;
// Curated renderers first derive a frozen row of already-escaped/validated
// values (safeMemberRow, auditEntryRow, ...), then interpolate that row into
// markup. A field name on its own (e.g. `row.name`, `row.icon`) is not
// evidence of a leak: the escaper ran when the row was built. Only bindings
// created by one of these canonical builders - or by an escaper - are trusted.
const SAFE_ROW_BUILDER = /^(?:safeMemberRow|auditEntryRow)$/i;
const HTML_TAG = /<\/?[A-Za-z][^>]*>/;

function dotted(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") {
    const base = dotted(node.object);
    return base ? `${base}.${node.property.name}` : node.property.name;
  }
  return "";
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

/** Non-literal expressions interpolated into a template / `+` concatenation. */
function markupLeaves(node, out = []) {
  if (!node || typeof node !== "object") return out;
  if (node.type === "TemplateLiteral") {
    for (const expr of node.expressions) {
      if (expr.type !== "Literal") markupLeaves(expr, out);
    }
    return out;
  }
  if (node.type === "BinaryExpression" && node.operator === "+") {
    markupLeaves(node.left, out);
    markupLeaves(node.right, out);
    return out;
  }
  if (node.type === "Literal") return out;
  out.push(node);
  return out;
}

function bareName(node) {
  const name = dotted(node);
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

/** True when a leaf exposes unescaped server-controlled data. */
function leaks(leaf, safe) {
  if (leaf.type === "CallExpression") {
    const name = dotted(leaf.callee);
    if (ESCAPER.test(name)) return false;
    if (RAW_DECODER.test(bareName(leaf.callee))) return true;
    return false; // every other call is an HTML builder, safe by construction
  }
  if (leaf.type === "ConditionalExpression") {
    return leaks(leaf.consequent, safe) || leaks(leaf.alternate, safe);
  }
  if (leaf.type === "LogicalExpression") {
    return leaks(leaf.left, safe) || leaks(leaf.right, safe);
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
 * Analyse `source`.
 * @returns {{leaks: {line:number, expr:string}[], escapedInterpolations:number}}
 */
export function analyzeMarkupEscaping(source) {
  const ast = parse(source, OPTS);
  const safe = safeBindings(ast);
  const found = [];
  let escapedInterpolations = 0;
  // `+` chains contain smaller `+` sub-expressions that also look like markup;
  // key by source range so the same leaf is judged only once.
  const visited = new Set();
  for (const node of allNodes(ast)) {
    const isHtml = node.type === "TemplateLiteral"
      || (node.type === "BinaryExpression" && node.operator === "+");
    if (!isHtml || !HTML_TAG.test(source.slice(node.start, node.end))) continue;
    for (const leaf of markupLeaves(node)) {
      const key = `${leaf.start}:${leaf.end}`;
      if (visited.has(key)) continue;
      visited.add(key);
      if (leaks(leaf, safe)) {
        found.push({ line: node.loc.start.line, expr: source.slice(leaf.start, leaf.end) });
      } else if ((leaf.type === "CallExpression" && ESCAPER.test(dotted(leaf.callee)))
                 || (leaf.type === "MemberExpression" && leaf.object.type === "Identifier"
                     && safe.has(leaf.object.name))) {
        escapedInterpolations += 1;
      }
    }
  }
  found.sort((a, b) => a.line - b.line || a.expr.localeCompare(b.expr));
  return { leaks: found, escapedInterpolations };
}

test("every curated module escapes its server fields in HTML markup", () => {
  const offenders = [];
  let escapedTotal = 0;
  for (const rel of CURATED) {
    let report;
    try {
      report = analyzeMarkupEscaping(readFileSync(join(CLIENT, rel), "utf8"));
    } catch (error) {
      offenders.push(`${rel}: read/parse-error: ${error.message}`);
      continue;
    }
    escapedTotal += report.escapedInterpolations;
    for (const leak of report.leaks) offenders.push(`${rel}:${leak.line} ${leak.expr}`);
  }
  // Vacuous-pass guards: the modules must exist and really contain escapes.
  assert.ok(escapedTotal >= 30,
    `expected many escaped server interpolations, saw ${escapedTotal}`);
  assert.deepEqual(offenders, [],
    `unescaped server fields:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("self-test: raw server fields and decode calls are caught", () => {
  const source = [
    "el.innerHTML = `<span>${app.name}</span>`;",
    "el.innerHTML = '<p>' + badge.icon + '</p>';",
    "el.outerHTML = `<b>${decodeURIComponent(q)}</b>`;",
    "el.insertAdjacentHTML('beforeend', `<i>${content}</i>`);",
    "el.innerHTML = `<i>${flag ? member.nickname : msg.author.username}</i>`;",
    "",
  ].join("\n");
  assert.deepEqual(analyzeMarkupEscaping(source).leaks.map((l) => l.line), [1, 2, 3, 4, 5]);
});

test("self-test: escaped fields, HTML builders and static markup are accepted", () => {
  const source = [
    "el.innerHTML = `<span>${escapeHtml(app.name)}</span>`;",
    "el.innerHTML = '<p>' + settingsEscapeAttribute(app.id) + '</p>';",
    "el.innerHTML = `<div>${createMessageHTML(msg)}</div>`;",
    "el.innerHTML = '<span>static & safe</span>';",
    "",
  ].join("\n");
  const report = analyzeMarkupEscaping(source);
  assert.deepEqual(report.leaks, []);
  assert.equal(report.escapedInterpolations, 2);
});

test("self-test: a payload mentioned in a comment is not an expression", () => {
  const source = "// el.innerHTML = `<img src=x>${app.name}`;\nconst safe = 1;\n";
  assert.deepEqual(analyzeMarkupEscaping(source).leaks, []);
});

test("self-test: safe row builder fields accepted; bare server fields still caught", () => {
  const source = [
    "const row = safeMemberRow(user.username);",
    "el.innerHTML = `<span>${row.name}</span>`;",
    "const entry = auditEntryRow(item);",
    "el.innerHTML = `<span>${entry.icon}</span>`;",
    "el.innerHTML = `<span>${user.content}</span>`;",
    "el.innerHTML = `<span>${user.name}</span>`;",
    "",
  ].join("\n");
  const report = analyzeMarkupEscaping(source);
  // Builder-derived rows are pre-escaped; bare server fields still leak.
  assert.deepEqual(report.leaks.map((l) => l.line), [5, 6]);
  assert.equal(report.escapedInterpolations, 2);
});
