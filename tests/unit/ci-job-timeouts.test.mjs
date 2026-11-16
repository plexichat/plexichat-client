/**
 * Every real job in the client pipeline must bound its own runtime.
 *
 * GitLab's global default is a poor backstop for a busy shared runner: a job
 * that hangs on a network fetch or a stalled container occupies a core until
 * the global limit, and back-to-back pushes queue behind it. The client CI
 * already gives every job an explicit timeout; this test is the ratchet that
 * stops a newly added job from quietly arriving without one, or with a value
 * too large to bound anything.
 *
 * The CI file is read as text (no YAML dependency). Top-level pipeline keys
 * (stages, variables, cache, workflow, default) and hidden anchors are not
 * jobs and are skipped. Run with: node --test tests/unit/ci-job-timeouts.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const CI = readFileSync(resolve(HERE, "..", "..", ".gitlab-ci.yml"), "utf8");
const RESERVED = new Set(["stages", "workflow", "default", "variables", "cache", "include"]);
const JOB_KEY = /^([A-Za-z0-9_.:-]+):\s*$/;
const TIMEOUT = /^\s+timeout:\s*(\d+)([smhd])\s*$/;
const UNIT_MINUTES = { s: 1 / 60, m: 1, h: 60, d: 1440 };
const MAX_MINUTES = 120;

/** Map each real job name to the lines of its body. */
function jobs() {
  const lines = CI.split("\n");
  const found = new Map();
  let current = null;
  let body = [];
  for (const line of lines) {
    const match = JOB_KEY.exec(line);
    if (match && !/^\s/.test(line)) {
      if (current !== null) found.set(current, body);
      const name = match[1];
      current = RESERVED.has(name) || name.startsWith(".") ? null : name;
      body = [];
      continue;
    }
    if (current !== null) body.push(line);
  }
  if (current !== null) found.set(current, body);
  return found;
}

const all = jobs();

test("the CI parser finds the pipeline's jobs", () => {
  assert.ok(all.size > 10, `only found ${all.size} jobs; the parser is not reading the CI file`);
  assert.ok(all.has("lint:pre-commit") && all.has("build:vite"));
});

for (const [name, body] of all) {
  test(`${name} declares a bounded timeout`, () => {
    const values = body.map((line) => TIMEOUT.exec(line)).filter(Boolean);
    assert.ok(values.length > 0, `${name} has no parsable timeout in .gitlab-ci.yml`);
    const [amount, unit] = values[0].slice(1);
    const minutes = Number(amount) * UNIT_MINUTES[unit];
    assert.ok(minutes > 0 && minutes <= MAX_MINUTES,
      `${name} timeout ${amount}${unit} is outside (0, ${MAX_MINUTES}] minutes`);
  });
}
