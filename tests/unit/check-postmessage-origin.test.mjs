/**
 * Pins scripts/check-postmessage-origin.mjs, the guard that keeps a token or
 * message from being broadcast to every frame through postMessage. The tree
 * currently has no cross-window postMessage at all, so these fixtures supply
 * both the safe shapes (worker calls, a specific origin) and the regressions.
 */
/* global process */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

const SCRIPT = resolve("scripts/check-postmessage-origin.mjs");

function fixture(content) {
  const root = mkdtempSync(join(tmpdir(), "postmessage-"));
  const full = join(root, "src/js/app.js");
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
  return root;
}

function run(root) {
  return spawnSync(process.execPath, [SCRIPT], { cwd: root, encoding: "utf8" });
}

test("passes on worker messages, a named origin and comments", () => {
  const root = fixture([
    "worker.postMessage({ type: 'tick' });",
    "self.postMessage({ ok: true });",
    "window.postMessage({ token }, 'https://app.example.com');",
    "// window.postMessage(x, '*') is only a comment here",
    "",
  ].join("\n"));
  try {
    const result = run(root);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /names its target origin/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fails on a wildcard target and a window call with no target", () => {
  const root = fixture([
    "window.postMessage({ token: session }, '*');",
    "top.postMessage(payload);",
    "",
  ].join("\n"));
  try {
    const result = run(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Found 2 unbounded postMessage/);
    assert.match(result.stderr, /app\.js:1 postMessage\(\.\.\., "\*"\)/);
    assert.match(result.stderr, /app\.js:2 top\.postMessage has no target origin/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a wildcard target is rejected even on a worker-shaped receiver", () => {
  const root = fixture("self.postMessage(msg, '*');\n");
  try {
    const result = run(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /postMessage\(\.\.\., "\*"\) to any origin/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
