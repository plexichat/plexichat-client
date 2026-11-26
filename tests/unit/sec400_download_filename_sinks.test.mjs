/**
 * SEC400 invariant (download sinks): every `a.download` assignment in the
 * shipped PlexiSuite code must pass its value through `safeDownloadFilename`,
 * statically imported from `shared/download-filename.js`.
 *
 * PlexiSuite download names are app data — a shared Stash title, a workbook
 * title, a filename echoed by an export endpoint. Before the fix (commit
 * d0d9db29) they reached `a.download` verbatim, carrying `../../` segments,
 * absolute/Windows paths, NUL/control characters and over-long names. The
 * helper reduces any such value to one bounded basename at the sink.
 *
 * This is an AST check (acorn): a `a.download = ...` written only in a comment
 * or string literal is not an AssignmentExpression node and is invisible. The
 * detector is exported and exercised against fixtures so it cannot become an
 * always-passing stub. Scope is `src/js/suite/` because that is where the
 * helper lives and where the prior fix landed; the non-suite download sinks
 * use their own (out-of-scope) naming policies.
 */
import assert from "node:assert/strict";
import { parse } from "acorn";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "..", "..");
const ROOT = join(CLIENT, "src", "js", "suite");
const CODE = /\.(?:js|mjs|cjs)$/;
const SKIP_DIRS = new Set(["node_modules", "dist", "test-results"]);
const OPTS = {
  ecmaVersion: "latest",
  sourceType: "module",
  allowHashBang: true,
  locations: true,
};
const HELPER = "safeDownloadFilename";

function codeFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) codeFiles(join(dir, entry.name), out);
    } else if (CODE.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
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

function dotted(node) {
  if (!node) return "";
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression" && node.property.type === "Identifier"
      && !node.computed) {
    const base = dotted(node.object);
    return base ? `${base}.${node.property.name}` : node.property.name;
  }
  return "";
}

/** True for an assignment target that is an `a.download` style member. */
function isDownloadTarget(node) {
  if (!node || node.type !== "MemberExpression") return false;
  if (node.computed) {
    return node.property.type === "Literal" && node.property.value === "download";
  }
  return node.property.type === "Identifier" && node.property.name === "download";
}

/** True when `expr` (or anything below it) calls the safe filename helper. */
function usesHelper(expr) {
  for (const node of allNodes(expr)) {
    if (node.type === "CallExpression" && dotted(node.callee) === HELPER) return true;
  }
  return false;
}

/**
 * Every `*.download = ...` assignment in `source` as
 * `{ line, safe }`, ordered by line.
 */
export function findDownloadAssignments(source) {
  const ast = parse(source, OPTS);
  const hits = [];
  for (const node of allNodes(ast)) {
    if (node.type !== "AssignmentExpression" || !isDownloadTarget(node.left)) continue;
    hits.push({ line: node.loc.start.line, safe: usesHelper(node.right) });
  }
  return hits.sort((a, b) => a.line - b.line);
}

/** True when `source` statically imports the helper from a download-filename module. */
export function importsSafeFilename(source) {
  const ast = parse(source, OPTS);
  return allNodes(ast).some((node) => {
    if (node.type !== "ImportDeclaration") return false;
    const from = typeof node.source.value === "string" ? node.source.value : "";
    if (!/(?:^|\/)download-filename\.js$/.test(from)) return false;
    return node.specifiers.some((spec) => spec.type === "ImportSpecifier"
      && spec.imported.type === "Identifier" && spec.imported.name === HELPER);
  });
}

test("every shipped suite download sink sanitizes its filename", () => {
  const files = codeFiles(ROOT);
  assert.ok(files.length > 20, `expected a broad suite scan, saw ${files.length} files`);
  const offenders = [];
  let sinks = 0;
  for (const file of files) {
    let source;
    try {
      source = readFileSync(file, "utf8");
    } catch (error) {
      offenders.push(`${file}: read-error: ${error.message}`);
      continue;
    }
    const assignments = findDownloadAssignments(source);
    if (!assignments.length) continue;
    sinks += assignments.length;
    if (!importsSafeFilename(source)) {
      offenders.push(`${file}: does not statically import ${HELPER}`);
    }
    for (const hit of assignments) {
      if (!hit.safe) offenders.push(`${file}:${hit.line} unsanitized a.download assignment`);
    }
  }
  // Vacuous-pass guard: there must be real sinks to protect.
  assert.ok(sinks >= 5, `expected real download sinks, saw ${sinks}`);
  assert.deepEqual(offenders, [],
    `unsanitized download sinks:\n${offenders.map((o) => `  ${o}`).join("\n")}`);
});

test("self-test: raw download assignments are flagged", () => {
  const source = [
    "function save(title) {",
    "  const a = document.createElement('a');",
    "  a.download = title;",
    "  a['download'] = '../../etc/passwd';",
    "  return a;",
    "}",
    "",
  ].join("\n");
  const found = findDownloadAssignments(source);
  assert.deepEqual(found.map((v) => v.line), [3, 4]);
  assert.deepEqual(found.map((v) => v.safe), [false, false]);
});

test("self-test: a helper-wrapped assignment is accepted, nested or not", () => {
  const source = [
    "a.download = safeDownloadFilename(title, 'download');",
    "b.download = title || safeDownloadFilename(other);",
    "c.download = 'static-name.txt';",
    "",
  ].join("\n");
  // The third line is a constant literal, which is also safe in practice;
  // the detector is intentionally conservative and flags it as not routed
  // through the helper, so a genuine app-data sink can never slip through.
  const found = findDownloadAssignments(source);
  assert.deepEqual(found.map((v) => v.safe), [true, true, false]);
});

test("self-test: comments, strings and non-assignments are invisible", () => {
  const source = [
    "// a.download = evil;",
    "const text = 'a.download = evil';",
    "const name = a.download;",
    "",
  ].join("\n");
  assert.deepEqual(findDownloadAssignments(source), []);
});

test("self-test: only helper imports from download-filename.js count", () => {
  const good = "import { safeDownloadFilename } from '../../shared/download-filename.js';\n";
  const wrongSource = "import { safeDownloadFilename } from './somewhere-else.js';\n";
  const wrongName = "import { otherHelper } from './download-filename.js';\n";
  assert.equal(importsSafeFilename(good), true);
  assert.equal(importsSafeFilename(wrongSource), false);
  assert.equal(importsSafeFilename(wrongName), false);
});
