#!/usr/bin/env node
/**
 * Hard memory cap for every client `node --test` invocation.
 *
 * Why this exists: a runaway assertion that deep-diffs happy-dom DOM objects
 * grew the V8 heap at ~100 MB/s and pushed the box into swap (one incident ate
 * ~30 GB and froze the whole LXC). Capping the heap makes that test die in
 * seconds instead: a single file under --max-old-space-size=512 OOMed around
 * 450 MB and exited rather than consuming swap.
 *
 * This wrapper is the single entry point for the unit and supply-chain suites
 * (npm scripts and CI). It:
 *
 *   1. appends `--max-old-space-size=512` to NODE_OPTIONS. NODE_OPTIONS is
 *      inherited by every `node --test` worker process, so each test file is
 *      capped individually, on every platform (including Windows).
 *   2. on POSIX, adds an OS-level `ulimit -v` backstop for native/external
 *      allocations that the V8 heap cap cannot see. The default is 16 GiB:
 *      a single happy-dom Window reserves ~1.5 GiB of virtual address space
 *      here, and sqlite-wasm reserves a 2 GiB WebAssembly.Memory on top of
 *      Node's own address-space reservations, so an 8 GiB ceiling rejects
 *      legitimate WASM-backed tests. Override with PLEXICHAT_TEST_VMEM_KB if
 *      a job needs a different ceiling.
 *
 * Windows has no `ulimit`, so only the V8 cap applies there; set NODE_OPTIONS
 * yourself if you also need an OS-level limit.
 *
 *   node scripts/run-node-test.mjs tests/unit/*.test.mjs
 *   node scripts/run-node-test.mjs --test-concurrency=2 tests/unit/*.test.mjs
 */
import { spawnSync } from 'node:child_process';

const HEAP_CAP = '--max-old-space-size=512';
const VMEM_KB = Number(process.env.PLEXICHAT_TEST_VMEM_KB ?? 16777216);
const existing = process.env.NODE_OPTIONS;
const env = {
    ...process.env,
    NODE_OPTIONS: existing ? `${existing} ${HEAP_CAP}` : HEAP_CAP,
};

const args = process.argv.slice(2);
const result = process.platform === 'win32'
    ? spawnSync(process.execPath, ['--test', ...args], { stdio: 'inherit', env })
    // Args go through as positional parameters of `sh -c`: no re-quoting, no
    // injection. `exec` keeps the test runner as the single capped process.
    : spawnSync(
        '/bin/sh',
        ['-c', 'ulimit -v "$1" 2>/dev/null || true; shift; exec node --test "$@"', 'run-node-test', String(VMEM_KB), ...args],
        { stdio: 'inherit', env },
    );

if (result.error) {
    console.error(`run-node-test: ${result.error.message}`);
    process.exit(1);
}
if (result.signal) {
    process.kill(process.pid, result.signal);
}
process.exitCode = result.status ?? 1;
