/**
 * Before/after micro-benchmark for the forward modal option memo.
 *
 * Run: node tests/unit/forward-options-bench.mjs
 *
 * "before" = the original derivation (buildForwardTargetOptionsUncached),
 * which re-escapes every server-controlled name on every modal open.
 * "after"  = the bounded, escape-preserving memo (buildForwardTargetOptions)
 * on a warm cache, which is what repeated opens of the same channel list see.
 */
import { performance } from 'node:perf_hooks';
import {
    buildForwardTargetOptionsUncached,
    buildForwardTargetOptions,
    forwardOptionsCache,
    forwardOptionComputes,
} from '../../src/js/features/forward-options.js';

function makeDataset(servers = 6, channelsPerServer = 400) {
    const dms = [];
    for (let i = 0; i < 60; i += 1) {
        dms.push({ id: 'dm-' + i, name: 'DM <"user ' + i + '">' });
    }
    const srv = [];
    const chans = {};
    for (let s = 0; s < servers; s += 1) {
        const sid = 'srv-' + s;
        srv.push({ id: sid, name: 'Server <' + s + '>' });
        chans[sid] = [];
        for (let c = 0; c < channelsPerServer; c += 1) {
            chans[sid].push({
                id: 'ch-' + s + '-' + c,
                channel_type: c % 7 === 0 ? 'voice' : 'text',
                name: 'channel "<' + s + '/' + c + '>" & more',
            });
        }
    }
    return { dms, srv, chans };
}

function timeIt(fn, iterations) {
    const t0 = performance.now();
    let sink = 0;
    for (let i = 0; i < iterations; i += 1) sink += fn(i).length;
    const ms = performance.now() - t0;
    return { ms, sink };
}

const data = makeDataset();
const { dms, srv, chans } = data;
const ITERATIONS = 300;

// --- before: uncached derivation on every call ---
const before = timeIt(() => buildForwardTargetOptionsUncached(dms, srv, chans), ITERATIONS);

// --- after: warm bounded memo ---
forwardOptionsCache.clear();
forwardOptionComputes.count = 0;
buildForwardTargetOptions(dms, srv, chans); // cold priming call
const computesBeforeWarm = forwardOptionComputes.count;
const after = timeIt(() => buildForwardTargetOptions(dms, srv, chans), ITERATIONS);
const warmComputes = forwardOptionComputes.count - computesBeforeWarm;

const beforeMs = before.ms.toFixed(2);
const afterMs = after.ms.toFixed(2);
const speedup = (before.ms / Math.max(after.ms, 0.0001)).toFixed(1);
const optionCount = buildForwardTargetOptionsUncached(dms, srv, chans).split('<option').length - 1;

console.log('forward target options per open:', optionCount);
console.log(`before (uncached, ${ITERATIONS} opens): ${beforeMs} ms`);
console.log(`after  (warm memo, ${ITERATIONS} opens): ${afterMs} ms`);
console.log(`speedup: ${speedup}x`);
console.log(`derivations during warm loop: ${warmComputes} (expected 0)`);
console.log(`cache size after warm loop: ${forwardOptionsCache.size}`);
