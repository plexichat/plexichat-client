/**
 * Locks in scripts/check-storage-access.mjs coverage of the storage helpers.
 *
 * The check has two jobs: fail a raw Web storage access nothing guards, and let
 * every call to a helper in src/js/storage.js through untouched. The second is
 * the half that rots quietly -- a helper call is an ordinary function call, and
 * a pattern loose enough to stop recognising it is loose enough to swallow the
 * raw access sitting next to it.
 */
/* global process */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

const SCRIPT = resolve("scripts/check-storage-access.mjs");
const STORAGE_MODULE = resolve("src/js/storage.js");

/** Every helper the shared module exports, so a new one is covered on arrival. */
const HELPERS = [
  ...readFileSync(STORAGE_MODULE, "utf8").matchAll(
    /export (?:function (\w+)|\bconst (\w+)\s*=\s*\()/g,
  ),
].map((match) => match[1] || match[2]);

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), "storage-coverage-"));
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

function check(files) {
  const root = fixture(files);
  try {
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("every helper exported by storage.js can be called without a false positive", () => {
  assert.deepEqual(HELPERS.sort(), [
    "readJsonStorage",
    "readSessionStorage",
    "readStorage",
    "removeSessionStorage",
    "removeStorage",
    "writeJsonStorage",
    "writeSessionStorage",
    "writeStorage",
  ]);
  for (const name of HELPERS) {
    const result = check({
      "src/js/use.js": [
        "import * as storage from './storage.js';",
        "export function use(value) {",
        `  return storage.${name}('plexichat-key', value);`,
        "}",
        "",
      ].join("\n"),
    });
    assert.equal(result.status, 0, `${name} was flagged: ${result.stderr}`);
    assert.match(result.stdout, /All 0 direct Web storage access\(es\) are guarded/);
  }
});

test("a lookalike of a safeStorage helper does not buy the exemption", () => {
  const result = check({
    "src/js/lookalike.js": [
      "export function clear() {",
      "  return customerSafeStorageRemove(localStorage, 'plexichat_api_cache');",
      "}",
      "",
    ].join("\n"),
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /lookalike\.js:2 localStorage/);
});

test("the safeStorage exemption reaches an argument on the next line", () => {
  const result = check({
    "src/js/wrapped.js": [
      "export function clear() {",
      "  return safeStorageRemove(",
      "    localStorage,",
      "    'plexichat_api_cache',",
      "  );",
      "}",
      "",
    ].join("\n"),
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /All 0 direct Web storage access\(es\) are guarded/);
});

test("a helper call earlier in the file does not exempt a later raw access", () => {
  const result = check({
    "src/js/mixed.js": [
      "export function save(value) {",
      "  writeStorage('plexichat-key', value);",
      "}",
      "export function load() {",
      "  return localStorage.getItem('plexichat-key');",
      "}",
      "",
    ].join("\n"),
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /mixed\.js:5 localStorage/);
});

test("the safeStorage exemption ends with its own call expression", () => {
  const result = check({
    "src/js/after.js": [
      "export const ok = () => safeStorageRemove(localStorage, 'plexichat_api_cache');",
      "export const bad = localStorage.getItem('plexichat-theme');",
      "",
    ].join("\n"),
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /after\.js:2 localStorage/);
});
