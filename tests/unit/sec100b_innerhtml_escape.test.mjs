/**
 * SEC100B invariant: dynamic HTML sinks never interpolate raw, unescaped data.
 *
 * Assigning attacker-influenced text to ``element.innerHTML`` (or
 * ``outerHTML`` / ``insertAdjacentHTML``) is the classic stored-XSS sink. The
 * client's defence is to route echoed values through the shared escaping
 * helpers (``escapeHtml`` / ``escapeAttribute`` in ``src/js/ui/sanitize.js``)
 * or through an HTML producer that already escapes (``createMessageHTML``,
 * ``sanitizeHtml``, ``renderSkeleton*``, ...).
 *
 * The suite parses src/js into an AST and follows values through template
 * interpolations and ``+`` concatenations, rather than pattern-matching text.
 * It flags a sink only when a recognisably user-controlled field, a raw
 * decoding call, or a navigation/storage source is interpolated *without* an
 * escape helper in that position. Static markup, numeric counters and calls to
 * HTML builders are safe by construction and are not flagged.
 */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const ROOT = "src/js";
const SKIP_DIRS = new Set(["node_modules", "dist", "test-results"]);
const EXT = /\.(?:js|mjs|cjs)$/;
const PARSE_OPTIONS = {
  ecmaVersion: "latest",
  sourceType: "module",
  allowHashBang: true,
  locations: true,
};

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

/** Calls whose return value is known-safe HTML / escaped text. */
const ESCAPER = /escapeHtml|escapeHTML|escapeAttribute|escapeHtmlText|escapeCssSelector|sanitize/i;
/** Calls that decode or fetch raw data — dangerous straight into innerHTML. */
const RAW_SOURCE = /^(?:decodeURIComponent|decodeURI|atob|unescape)$/;
/** Object properties that carry user-controlled text throughout the client. */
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
/** HTML sink property names on assignment targets. */
const HTML_PROPS = new Set(["innerHTML", "outerHTML"]);

/** Dynamic leaves interpolated into an HTML-sink right-hand side. */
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
    const name = dottedName(expr.callee);
    if (ESCAPER.test(name)) return false;
    const bare = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : name;
    if (RAW_SOURCE.test(bare)) return true;
    // HTML builders (createMessageHTML, renderSkeleton*, .join, ...) emit their
    // own markup; they are not raw user text.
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

/**
 * Return every unsafe HTML sink in `source` as {line, reason}.
 */
export function findUnsafeHtml(source) {
  const ast = parse(source, PARSE_OPTIONS);
  const violations = [];
  const stack = [ast];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;

    let htmlArg = null;
    if (node.type === "AssignmentExpression"
        && node.left.type === "MemberExpression"
        && !node.left.computed
        && node.left.property.type === "Identifier"
        && HTML_PROPS.has(node.left.property.name)) {
      htmlArg = node.right;
    } else if (node.type === "CallExpression"
        && node.callee.type === "MemberExpression"
        && !node.callee.computed
        && node.callee.property.type === "Identifier"
        && node.callee.property.name === "insertAdjacentHTML") {
      htmlArg = node.arguments[1];
    }

    if (htmlArg) {
      for (const leaf of dynamicLeaves(htmlArg)) {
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

test("no HTML sink in src/js interpolates raw user data", () => {
  const files = walk(ROOT);
  assert.ok(files.length > 400, `expected a broad AST scan, only saw ${files.length} files`);
  const offenders = [];
  for (const file of files) {
    let violations;
    try {
      violations = findUnsafeHtml(readFileSync(file, "utf8"));
    } catch (error) {
      offenders.push(`${file}: parse-error: ${error.message}`);
      continue;
    }
    for (const violation of violations) {
      offenders.push(`${file}:${violation.line} ${violation.reason}`);
    }
  }
  assert.deepEqual(offenders, [], `unsafe HTML sinks:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("synthetic violations: raw fields, decoded data and navigation sources are caught", () => {
  const source = [
    "el.innerHTML = `<span>${user.username}</span>`;",
    "el.innerHTML = '<p>' + decodeURIComponent(q) + '</p>';",
    "el.innerHTML = `<b>${location.hash}</b>`;",
    "el.insertAdjacentHTML('beforeend', `<i>${msg.content}</i>`);",
    "el.outerHTML = `<u>${note.text}</u>`;",
    "",
  ].join("\n");
  assert.deepEqual(findUnsafeHtml(source).map((v) => v.line), [1, 2, 3, 4, 5]);
});

test("escaped values, builder output and static markup are accepted", () => {
  const source = [
    "el.innerHTML = `<span>${escapeHtml(user.username)}</span>`;",
    "el.innerHTML = '<p>' + window.escapeAttribute(note.title) + '</p>';",
    "el.innerHTML = `<div>${createMessageHTML(msg)}</div>`;",
    "el.insertAdjacentHTML('beforeend', `<i>${sanitizeHtml(raw)}</i>`);",
    "el.innerHTML = '<span>static & safe</span>';",
    "el.innerHTML = `<span>${count + 1}</span>`;",
    "",
  ].join("\n");
  assert.deepEqual(findUnsafeHtml(source), []);
});

test("the += assignment form is checked just like =", () => {
  const source = "el.innerHTML += `<span>${msg.content}</span>`;\n";
  assert.equal(findUnsafeHtml(source).length, 1);
});
