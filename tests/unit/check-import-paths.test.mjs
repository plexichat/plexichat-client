/**
 * Pins scripts/check-import-paths.mjs, the lint step that fails a relative
 * import which resolves to no file. The script is the only thing standing
 * between a mistyped `../` chain and a red `vite build`, so its own contract
 * (what it resolves, what it ignores, how it reports) is tested here.
 */
/* global process */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

const SCRIPT = resolve("scripts/check-import-paths.mjs");

/** Lay out fixture files under a throwaway src/js root. */
function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), "import-paths-"));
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

test("passes when every relative specifier resolves", () => {
  const root = fixture({
    "src/js/storage.js": "export const read = () => null;\n",
    "src/js/parts/index.js": "export const part = 1;\n",
    "src/js/app/main.js": [
      'import { read } from "../storage";',
      'import "../parts";',
      'import "./side-effect.js?cache=1";',
      'import "some-package";',
      'import "https://cdn.example.com/mod.js";',
      'const lazy = () => import("../parts");',
      "",
    ].join("\n"),
    "src/js/app/side-effect.js": "export {};\n",
  });
  try {
    const result = run(root);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Every relative import in src\/js resolves/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fails naming the file, line and specifier of a broken ../ chain", () => {
  const root = fixture({
    "src/js/storage.js": "export const read = () => null;\n",
    "src/js/modules/servers/parts/panel.js": [
      "// a comment mentioning '../storage.js' must be ignored",
      'import { read } from "../../../storage.js";',
      'import { write } from "../../storage.js";',
      "export { read, write };",
      "",
    ].join("\n"),
  });
  try {
    const result = run(root);
    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /src\/js\/modules\/servers\/parts\/panel\.js:3 \.\.\/\.\.\/storage\.js\n/,
    );
    // The resolving import on line 2 and the comment on line 1 stay quiet.
    assert.doesNotMatch(result.stderr, /panel\.js:2 /);
    assert.doesNotMatch(result.stderr, /panel\.js:1 /);
    assert.match(result.stderr, /Found 1 unresolved relative import/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fails on an unresolved dynamic import and a bare side-effect import", () => {
  const root = fixture({
    "src/js/app/main.js": [
      'import "../missing-side-effect.js";',
      'const load = () => import("./missing-dynamic.js");',
      "export { load };",
      "",
    ].join("\n"),
  });
  try {
    const result = run(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /main\.js:1 \.\.\/missing-side-effect\.js/);
    assert.match(result.stderr, /main\.js:2 \.\/missing-dynamic\.js/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
