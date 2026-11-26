/**
 * SEC100 invariant: no HTML-injection sink interpolates raw, unsanitized data.
 *
 * Assigning an unescaped value to ``element.innerHTML`` (or ``outerHTML``, or
 * the payload of ``insertAdjacentHTML``) is the classic stored-XSS sink. The
 * client's defence is to route echoed values through the shared escaping
 * helpers (``escapeHtml`` / ``escapeAttribute`` / ``sanitizeHtml`` ...) or
 * through an HTML producer that escapes its own output (``createMessageHTML``,
 * ``renderSkeleton*``, ...).
 *
 * This suite parses ``src/js`` into an AST with acorn so it can follow values
 * through template interpolations and ``+`` concatenations instead of
 * pattern-matching text. A sink is flagged only when a recognisably
 * user-controlled field, a raw decode, or a navigation/storage source reaches
 * the sink *without* an escape helper in that position. Static markup, numeric
 * counters and calls to HTML builders are safe by construction and are not
 * flagged.
 *
 * The detector is exported and exercised against fixtures, so a future edit
 * that turns it into an always-passing stub is caught immediately.
 */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "..", "..");
const ROOT = join(CLIENT, "src/js");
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
  if (node.type === "MemberExpression" && !node.computed
      && node.property.type === "Identifier") {
    const object = dottedName(node.object);
    return object ? `${object}.${node.property.name}` : node.property.name;
  }
  return "";
}

/** Calls whose return value is known-safe HTML / escaped text. */
const ESCAPER = /escapeHtml|escapeHTML|escapeAttribute|escapeHtmlText|escapeCssSelector|sanitize/i;
/** Calls that decode or fetch raw data — dangerous straight into an HTML sink. */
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

/** Dynamic leaves of an HTML value (template expressions, + operands). */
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
  if (DANGEROUS_SOURCE.test(dottedName(expr))
      || DANGEROUS_SOURCE.test(dottedName(expr.callee))
      || DANGEROUS_SOURCE.test(JSON.stringify(expr))) return true;
  if (expr.type === "CallExpression") {
    const name = dottedName(expr.callee);
    if (ESCAPER.test(name)) return false;
    const bare = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : name;
    return RAW_SOURCE.test(bare);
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
 * Pure detector. Returns every unsafe HTML-injection sink in `source` as
 * `{line, sink, reason}`, sorted by line.
 */
export function findHtmlInjectionViolations(source) {
  const ast = parse(source, PARSE_OPTIONS);
  const violations = [];
  const stack = [ast];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;

    // innerHTML / outerHTML assignments (both `=` and `+=`).
    if (node.type === "AssignmentExpression"
        && node.left.type === "MemberExpression"
        && !node.left.computed
        && node.left.property.type === "Identifier"
        && (node.left.property.name === "innerHTML"
            || node.left.property.name === "outerHTML")) {
      for (const leaf of dynamicLeaves(node.right)) {
        if (isRiskyValue(leaf)) {
          violations.push({
            line: node.loc.start.line,
            sink: node.left.property.name,
            reason: JSON.stringify(leaf).slice(0, 100),
          });
        }
      }
    }

    // insertAdjacentHTML(position, html) — argument 1 is the HTML payload.
    if (node.type === "CallExpression") {
      const name = dottedName(node.callee);
      const bare = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : name;
      if (bare === "insertAdjacentHTML") {
        const html = node.arguments[1];
        for (const leaf of dynamicLeaves(html)) {
          if (isRiskyValue(leaf)) {
            violations.push({
              line: node.loc.start.line,
              sink: "insertAdjacentHTML",
              reason: JSON.stringify(leaf).slice(0, 100),
            });
          }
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

test("no HTML-injection sink in src/js interpolates raw user data", () => {
  const files = walk(ROOT);
  assert.ok(files.length > 400, `expected a broad scan, only saw ${files.length} files`);
  const offenders = [];
  for (const file of files) {
    let violations;
    try {
      violations = findHtmlInjectionViolations(readFileSync(file, "utf8"));
    } catch (error) {
      offenders.push({ file, line: 0, sink: "parse-error", reason: error.message });
      continue;
    }
    for (const violation of violations) offenders.push({ file, ...violation });
  }
  assert.deepEqual(offenders, [], `unsafe HTML sinks:\n${offenders
    .map((o) => `  ${o.file}:${o.line} ${o.sink} ${o.reason}`)
    .join("\n")}`);
});

test("the detector flags raw fields, decoded data and navigation/storage sources", () => {
  const source = [
    "el.innerHTML = `<span>${user.username}</span>`;",
    "el.outerHTML = '<p>' + decodeURIComponent(q) + '</p>';",
    "el.insertAdjacentHTML('beforeend', `<b>${location.hash}</b>`);",
    "el.innerHTML = `<i>${sessionStorage.getItem('x')}</i>`;",
    "",
  ].join("\n");
  assert.deepEqual(findHtmlInjectionViolations(source).map((v) => v.line), [1, 2, 3, 4]);
  assert.deepEqual(
    findHtmlInjectionViolations(source).map((v) => v.sink),
    ["innerHTML", "outerHTML", "insertAdjacentHTML", "innerHTML"],
  );
});

test("escaped values, HTML builders and static markup are accepted", () => {
  const source = [
    "el.innerHTML = `<span>${escapeHtml(user.username)}</span>`;",
    "el.innerHTML = '<p>' + window.escapeAttribute(note.title) + '</p>';",
    "el.innerHTML = `<div>${createMessageHTML(msg)}</div>`;",
    "el.innerHTML = '<span>static & safe</span>';",
    "el.innerHTML = `<span>${count + 1}</span>`;",
    "el.insertAdjacentHTML('beforeend', '<em>static</em>');",
    "",
  ].join("\n");
  assert.deepEqual(findHtmlInjectionViolations(source), []);
});

test("a += sink is checked just like an = sink", () => {
  const source = "el.innerHTML += `<span>${msg.content}</span>`;\n";
  assert.equal(findHtmlInjectionViolations(source).length, 1);
});
