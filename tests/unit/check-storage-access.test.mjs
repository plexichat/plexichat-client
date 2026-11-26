/**
 * Pins scripts/check-storage-access.mjs, the lint step that fails a raw Web
 * storage access no try/catch protects. A refused storage area throws, so the
 * check's whole value is that it finds exactly the accesses that can take a
 * caller down -- and none of the ones that cannot.
 */
/* global process */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

const SCRIPT = resolve("scripts/check-storage-access.mjs");

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), "storage-access-"));
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return root;
}

function run(root) {
  return spawnSync(process.execPath, [SCRIPT], { cwd: root, encoding: "utf8" });
}

test("passes guarded accesses, safeStorage arguments and prose", () => {
  const root = fixture({
    "src/js/guarded.js": [
      "export function read(key) {",
      "  try {",
      "    return localStorage.getItem(key);",
      "  } catch {",
      "    return null;",
      "  }",
      "}",
      "export function nested(key) {",
      "  try {",
      "    const read = () => sessionStorage.getItem(key);",
      "    return read;",
      "  } catch {",
      "    return null;",
      "  }",
      "}",
      "export const clear = () => safeStorageRemove(localStorage, 'k');",
      "// localStorage.getItem('x') in a comment is not an access",
      "const doc = \"sessionStorage.setItem('x', 'y')\";",
      "export { doc };",
      "",
    ].join("\n"),
  });
  try {
    const result = run(root);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /All 2 direct Web storage access\(es\) are guarded/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fails an access outside any try block, naming file and line", () => {
  const root = fixture({
    "src/js/app/panel.js": [
      "export function theme() {",
      "  const createdAt = Date.now();",
      "  return localStorage.getItem('plexichat-theme');",
      "}",
      "",
    ].join("\n"),
  });
  try {
    const result = run(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /app\/panel\.js:3 localStorage/);
    assert.match(result.stderr, /Found 1 unguarded Web storage access/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fails an access in try/finally, which rethrows", () => {
  const root = fixture({
    "src/js/app/flush.js": [
      "export function flush() {",
      "  try {",
      "    localStorage.setItem('k', 'v');",
      "  } finally {",
      "    console.log('done');",
      "  }",
      "}",
      "",
    ].join("\n"),
  });
  try {
    const result = run(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /flush\.js:3 localStorage/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fails the window-prefixed form too", () => {
  const root = fixture({
    "src/js/app/zoom.js": "export const zoom = window.localStorage.getItem('z');\n",
  });
  try {
    const result = run(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /zoom\.js:1 window\.localStorage/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
