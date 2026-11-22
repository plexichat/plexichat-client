/**
 * SEC3 invariant: no raw user-controlled value reaches an innerHTML sink.
 *
 * Assigning unescaped text to ``element.innerHTML`` is the classic stored-XSS
 * sink. The client's defence is to route echoed values through the shared
 * escaping helpers (``escapeHtml``/``escapeAttribute`` in
 * ``src/js/ui/sanitize.js``) or through an HTML producer that already escapes
 * (``createMessageHTML``, ``renderSkeleton*``, ``sanitizeHtml``, ...).
 *
 * This suite parses src/js into an AST so it can follow values through
 * template interpolations and ``+`` concatenations rather than pattern-match
 * text. It flags a sink only when a recognisably user-controlled field or a
 * raw decoding / navigation / storage source is interpolated *without* an
 * escape helper in that position. Static markup, numeric counters and calls
 * to HTML-building helpers are safe by construction and are not flagged.
 */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const ROOT = "src/js";
const SKIP_DIRS = new Set(["node_modules", "dist", "test-results"]);
const EXT = /\.(?:js|mjs|cjs)$/;
const PARSE_OPTIONS = { ecmaVersion: "latest", sourceType: "module", allowHashBang: true, locations: true };

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(join(dir, entry.name), out);
    } else if (EXT.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

function dottedName(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") {
    const object = dottedName(node.object);
    return object ? `${object}.${node.property.name}` : node.property.name;
  }
  return "";
}

function calleeName(node) {
  return dottedName(node);
}

/** Calls whose return value is known-safe HTML / escaped text. */
const ESCAPER = /escapeHtml|escapeHTML|escapeAttribute|escapeHtmlText|escapeCssSelector|sanitize/i;
/** Calls that decode or fetch raw data — dangerous straight into innerHTML. */
const RAW_SOURCE = /^(?:decodeURIComponent|decodeURI|atob|unescape)$/;
/** Object properties that carry user-controlled text everywhere in the client. */
const USER_PROPS = new Set([
  "content", "message", "username", "displayName", "display_name", "nickname",
  "email", "bio", "description", "title", "reason", "text", "value", "note",
  "comment", "fullName", "custom_status", "customStatus",
]);
/** Bare identifiers that carry user-controlled text. */
const USER_IDS = new Set([
  "content", "message", "username", "displayName", "nickname", "email", "bio",
  "description", "reason", "note", "comment", "text", "value",
]);
/** Navigation / storage sources that must never be written as raw markup. */
const DANGEROUS_SOURCE = /document\.referrer|window\.name|location\.(?:hash|search|href)|localStorage\.getItem|sessionStorage\.getItem/;

/** Values interpolated into an innerHTML right-hand side. */
function dynamicLeaves(node, out = []) {
  if (!node || typeof node !== "object") return out;
  if (node.type === "TemplateLiteral") {
    for (const expression of node.expressions) {
      if (expression.type !== "Literal") out.push(expression);
    }
    return out;
  }
  if (node.type === "BinaryExpression" && node.operator === "+") {
    dynamicLeaves(node.left, out);
    dynamicLeaves(node.right, out);
    return out;
  }
  if (node.type === "Literal") return out;
  out.push(node);
  return out;
}

function isRiskyValue(expr) {
  if (DANGEROUS_SOURCE.test(dottedName(expr)) || DANGEROUS_SOURCE.test(JSON.stringify(expr))) return true;
  if (expr.type === "CallExpression") {
    const name = calleeName(expr.callee);
    if (ESCAPER.test(name)) return false;
    const bare = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : name;
    if (RAW_SOURCE.test(bare)) return true;
    // HTML builders (createMessageHTML, renderSkeleton*, .join, ...) emit
    // their own markup; they are not raw user text.
    return false;
  }
  if (expr.type === "ConditionalExpression") {
    return isRiskyValue(expr.consequent) || isRiskyValue(expr.alternate);
  }
  if (expr.type === "MemberExpression" && !expr.computed
      && expr.property.type === "Identifier" && USER_PROPS.has(expr.property.name)) {
    return true;
  }
  if (expr.type === "Identifier" && USER_IDS.has(expr.name)) return true;
  return false;
}

/** Return every unsafe innerHTML sink in `source` as {line, reason}. */
export function findInnerHtmlViolations(source) {
  const ast = parse(source, PARSE_OPTIONS);
  const violations = [];
  const stack = [ast];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;
    if (node.type === "AssignmentExpression"
        && node.left.type === "MemberExpression"
        && !node.left.computed
        && node.left.property.type === "Identifier"
        && node.left.property.name === "innerHTML") {
      for (const leaf of dynamicLeaves(node.right)) {
        if (isRiskyValue(leaf)) {
          violations.push({ line: node.loc.start.line, reason: JSON.stringify(leaf).slice(0, 100) });
        }
      }
    }
    for (const key of Object.keys(node)) {
      const value = node[key];
      if (Array.isArray(value)) stack.push(...value);
      else if (value && typeof value === "object") stack.push(value);
    }
  }
  return violations.sort((a, b) => a.line - b.line);
}

test("the canonical escape helpers exist and escape quotes as well as angle brackets", async () => {
  const sanitize = await import("../../src/js/ui/sanitize.js");
  for (const name of ["escapeHtml", "escapeAttribute"]) {
    assert.equal(typeof sanitize[name], "function", `${name} is not exported`);
  }
  const payload = `<img src=x onerror="alert('x')">`;
  const escaped = sanitize.escapeHtml(payload);
  assert.ok(!escaped.includes("<") && !escaped.includes('"') && !escaped.includes("'"));
});

test("no innerHTML sink in src/js interpolates raw user data", () => {
  const files = walk(ROOT);
  assert.ok(files.length > 400, `expected a broad scan, only saw ${files.length} files`);
  const offenders = [];
  for (const file of files) {
    let violations;
    try {
      violations = findInnerHtmlViolations(readFileSync(file, "utf8"));
    } catch (error) {
      offenders.push({ file, line: 0, reason: `parse error: ${error.message}` });
      continue;
    }
    for (const violation of violations) offenders.push({ file, ...violation });
  }
  assert.deepEqual(offenders, [], `unsafe innerHTML sinks:\n${offenders
    .map((o) => `  ${o.file}:${o.line} ${o.reason}`)
    .join("\n")}`);
});

test("the detector flags raw fields, decoded data and navigation sources", () => {
  const source = [
    "el.innerHTML = `<span>${user.username}</span>`;",
    "el.innerHTML = '<p>' + decodeURIComponent(q) + '</p>';",
    "el.innerHTML = `<b>${location.hash}</b>`;",
    "",
  ].join("\n");
  assert.deepEqual(findInnerHtmlViolations(source).map((v) => v.line), [1, 2, 3]);
});

test("escaped values and static markup are accepted", () => {
  const source = [
    "el.innerHTML = `<span>${escapeHtml(user.username)}</span>`;",
    "el.innerHTML = '<p>' + window.escapeAttribute(note.title) + '</p>';",
    "el.innerHTML = `<div>${createMessageHTML(msg)}</div>`;",
    "el.innerHTML = '<span>static & safe</span>';",
    "el.innerHTML = `<span>${count + 1}</span>`;",
    "",
  ].join("\n");
  assert.deepEqual(findInnerHtmlViolations(source), []);
});

test("a += sink is checked just like an = sink", () => {
  const source = "el.innerHTML += `<span>${msg.content}</span>`;\n";
  assert.equal(findInnerHtmlViolations(source).length, 1);
});
