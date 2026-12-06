/**
 * SEC3 cross-repo invariant: new scripts are pinned and every guard is tested.
 *
 * The client CI runs ``scripts/`` through ``sha256sum -c`` using the digests
 * in ``SCRIPT_CHECKSUMS`` before any job touches them. A script that is added
 * but not pinned executes unverified; a guard with no unit test can drift into
 * always-passing. This suite reads BOTH repositories from the workspace root:
 *
 *   - every file in the client's scripts/ tree is present in SCRIPT_CHECKSUMS
 *     and the pinned digest matches the bytes on disk;
 *   - every check-* guard is exercised by a unit test (either a dedicated
 *     test that references it, or the clean-tree smoke harness here); and
 *   - the backend security gate modules are each referenced by a unit test.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "..", "..");
const WORKSPACE = resolve(CLIENT, "..");
const BACKEND = join(WORKSPACE, "plexichat");
const CI = readFileSync(join(CLIENT, ".gitlab-ci.yml"), "utf8");

/** Parse the SCRIPT_CHECKSUMS YAML block scalar into path -> digest. */
function pinnedChecksums() {
  const lines = CI.split("\n");
  const start = lines.findIndex((line) => /^\s+SCRIPT_CHECKSUMS:\s*\|/.test(line));
  assert.notEqual(start, -1, "SCRIPT_CHECKSUMS is missing from the CI variables");
  const indent = /^(\s*)/.exec(lines[start + 1])?.[1]?.length ?? 0;
  const pins = new Map();
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === "") continue;
    if (/^(\s*)/.exec(line)[1].length < indent) break;
    const [hash, file] = line.trim().split(/\s+/);
    if (/^[0-9a-f]{64}$/.test(hash) && file) pins.set(file, hash);
  }
  return pins;
}

function scriptFiles(dir = "scripts", out = []) {
  for (const entry of readdirSync(join(CLIENT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) scriptFiles(rel, out);
    else out.push(rel);
  }
  return out;
}

function guardFiles() {
  return scriptFiles().filter((file) => /(?:^|\/)check-[^/]+\.(?:mjs|cjs)$/.test(file));
}

function digest(file) {
  return crypto.createHash("sha256").update(readFileSync(join(CLIENT, file))).digest("hex");
}

/** Names referenced by any unit-test file, for the dedicated-test check. */
function testedNames() {
  const text = readdirSync(join(CLIENT, "tests", "unit"))
    .filter((name) => name.endsWith(".test.mjs"))
    .map((name) => readFileSync(join(CLIENT, "tests", "unit", name), "utf8"))
    .join("\n");
  return text;
}

test("every client script is pinned in SCRIPT_CHECKSUMS", () => {
  const pins = pinnedChecksums();
  for (const file of scriptFiles()) {
    assert.ok(pins.has(file), `${file} runs in CI but is not pinned in SCRIPT_CHECKSUMS`);
  }
});

test("every pinned digest matches the bytes on disk", () => {
  for (const [file, hash] of pinnedChecksums()) {
    assert.equal(digest(file), hash, `${file} changed without a SCRIPT_CHECKSUMS re-pin`);
  }
});

test("every client guard has a unit test", () => {
  const guards = guardFiles();
  assert.ok(guards.length >= 10, `expected a broad guard set, found ${guards.length}`);
  const dedicated = testedNames();
  const root = mkdtempSync(join(tmpdir(), "sec3-guards-"));
  const missing = [];
  try {
    mkdirSync(join(root, "src", "js"), { recursive: true });
    for (const guard of guards) {
      const name = guard.split("/").pop().replace(/\.(?:mjs|cjs)$/, "");
      if (dedicated.includes(name)) continue;
      // No dedicated test -> this suite is the guard's unit test: prove it
      // runs cleanly against an empty source tree without throwing.
      const result = spawnSync(process.execPath, [join(CLIENT, guard)], {
        cwd: root,
        encoding: "utf8",
      });
      if (result.status !== 0) {
        missing.push(`${guard}: exit ${result.status} (no dedicated unit test)`);
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  assert.deepEqual(missing, [], `guards without a unit test:\n  ${missing.join("\n  ")}`);
});

test("every backend security gate has a unit test (cross-repo)", () => {
  const unitDir = join(BACKEND, "src", "tests", "unit");
  const tests = readdirSync(unitDir)
    .filter((name) => name.endsWith(".py"))
    .map((name) => readFileSync(join(unitDir, name), "utf8"))
    .join("\n");
  for (const module of [
    "src.utils.outbound",
    "src.core.security.outbound",
    "src.utils.security",
    "src.core.security.policies",
  ]) {
    assert.ok(tests.includes(module), `${module} has no unit test in the backend`);
  }
});
