/**
 * Pins scripts/check-dynamic-import-specifiers.mjs, the lint that keeps every
 * `import()` specifier static so vite can resolve the chunk at build time.
 * The tree is clean today; these cases make sure a computed specifier cannot
 * slip through as a runtime-only module load.
 */
/* global process */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

const SCRIPT = resolve("scripts/check-dynamic-import-specifiers.mjs");

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), "dynamic-imports-"));
  for (const [file, content] of Object.entries(files)) {
    const full = join(root, file);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return root;
}

function run(root) {
  return spawnSync(process.execPath, [SCRIPT], { cwd: root, encoding: "utf8" });
}

test("passes on string literals, static templates and JSDoc import types", () => {
  const root = fixture({
    "src/js/app.js": [
      "const one = () => import('./one.js');",
      'const two = () => import("../two.mjs");',
      "const three = () => import(`./three.js`);",
      "const pkg = () => import('some-package');",
      "/** @type {import('./types.js').Thing} */",
      "// import(variable) mentioned in a comment is not code",
      "",
    ].join("\n"),
  });
  try {
    const result = run(root);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /names its module statically/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fails on a variable, an interpolated template and a concatenated path", () => {
  const root = fixture({
    "src/js/app.js": [
      "export const a = (p) => import(p);",
      "export const b = (lang) => import(`./locales/${lang}.js`);",
      'export const c = (n) => import("./" + n);',
      "",
    ].join("\n"),
  });
  try {
    const result = run(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Found 3 dynamic import/);
    assert.match(result.stderr, /app\.js:1 import\(p\)/);
    assert.match(result.stderr, /app\.js:2 import\(`\.\/locales\/\$\{lang\}\.js`\)/);
    assert.match(result.stderr, /app\.js:3 import\(".\/" \+ n\)/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("accepts a bundler chunk-name comment before a literal specifier", () => {
  const root = fixture({
    "src/js/app.js": "const x = () => import(/* webpackChunkName: \"x\" */ './x.js');\n",
  });
  try {
    const result = run(root);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
