/**
 * Pins scripts/check-navigation-targets.mjs, the lint that keeps the three
 * URL-taking navigation APIs pointed at literals. The tree passes today (every
 * call uses a literal, usually "" for a print window), so the fixtures below
 * supply the computed-target regressions the guard has to catch.
 */
/* global process */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

const SCRIPT = resolve("scripts/check-navigation-targets.mjs");

function fixture(content) {
  const root = mkdtempSync(join(tmpdir(), "navigation-"));
  const full = join(root, "src/js/app.js");
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
  return root;
}

function run(root) {
  return spawnSync(process.execPath, [SCRIPT], { cwd: root, encoding: "utf8" });
}

test("passes on literals, print windows and local declarations", () => {
  const root = fixture([
    "var win = window.open('', '_blank');",
    "window.location.replace('/login');",
    "location.assign(\"/app\");",
    "location = '/';",
    "const location = modal.querySelector('.location').value;",
    "// window.open(untrustedUrl) is only a comment",
    "",
  ].join("\n"));
  try {
    const result = run(root);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /pointed at a literal URL/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fails on computed targets for each of the three APIs", () => {
  const root = fixture([
    "window.open(redirectUrl, '_blank');",
    "window.location.assign(nextUrl);",
    "document.location.replace('/x' + suffix);",
    "location = untrusted;",
    "",
  ].join("\n"));
  try {
    const result = run(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Found 4 navigation target/);
    assert.match(result.stderr, /app\.js:1 window\.open\( redirectUrl/);
    assert.match(result.stderr, /app\.js:2 window\.location\.assign\( nextUrl/);
    assert.match(result.stderr, /app\.js:3 document\.location\.replace\( '\/x' \+ suffix/);
    assert.match(result.stderr, /app\.js:4 location = untrusted/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("interpolated templates are rejected as navigation targets", () => {
  const root = fixture("window.open(`https://${host}/login`);\n");
  try {
    const result = run(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /window\.open\( `https:\/\/\$\{host\}\/login`/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
