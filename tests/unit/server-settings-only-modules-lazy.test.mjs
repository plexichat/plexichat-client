// Startup-cost guard: the AutoMod editor stays off the chat eager graph.
//
// servers.js (imported by entry-main.js on every chat load) used to import
// server-automod.js statically in addition to the lazy settings adapter. The
// module is only consumed by server-settings-ui.js, which is fetched on the
// first Server Settings open, so evaluating it (and its two validator modules)
// at startup was pure waste. This test walks the static import graph instead
// of matching single import lines, so a re-import from any other eager module
// is caught too. Scalar assertions only: module membership and byte sizes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const EAGER_ENTRY = resolve(ROOT, 'src/js/entry-main.js');
const LAZY_ENTRY = resolve(ROOT, 'src/js/modules/servers/parts/server-settings-ui.js');

/** Resolve a relative specifier to a real file, mirroring bundler resolution. */
function resolveSpecifier(fromFile, specifier) {
    if (!specifier.startsWith('.')) return null;
    const base = resolve(dirname(fromFile), specifier);
    for (const candidate of [base, `${base}.js`, resolve(base, 'index.js')]) {
        if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    }
    return null;
}

/** All modules reachable from `entry` through static imports/exports. */
function staticClosure(entry) {
    const seen = new Set();
    const stack = [entry];
    while (stack.length > 0) {
        const file = stack.pop();
        if (seen.has(file)) continue;
        seen.add(file);
        const source = readFileSync(file, 'utf8');
        const pattern = /^\s*(?:import|export)\s+(?:[^;]*?\sfrom\s+)?["']([^"']+)["']/gm;
        let match;
        while ((match = pattern.exec(source)) !== null) {
            const target = resolveSpecifier(file, match[1]);
            if (target) stack.push(target);
        }
    }
    return seen;
}

const eager = staticClosure(EAGER_ENTRY);
const lazy = staticClosure(LAZY_ENTRY);
const rel = (file) => file.slice(ROOT.length + 1);
const sizeOf = (module) => statSync(resolve(ROOT, module)).size;
const has = (closure, module) => [...closure].some((file) => rel(file) === module);

const PARTS = 'src/js/modules/servers/parts/';
const AUTOMOD = `${PARTS}server-automod.js`;
const AUTOMOD_TIMEOUT = `${PARTS}validate-automod-timeout.js`;
const AUTOMOD_PRIORITY = `${PARTS}validate-automod-priority.js`;

test('the chat eager graph does not evaluate the AutoMod editor', () => {
    for (const module of [AUTOMOD, AUTOMOD_TIMEOUT, AUTOMOD_PRIORITY]) {
        assert.equal(has(eager, module), false, `${module} is back on the chat startup graph`);
    }
});

test('the lazy settings chunk still owns the AutoMod tab', () => {
    assert.equal(has(lazy, `${PARTS}server-settings-ui.js`), true);
    assert.equal(has(lazy, AUTOMOD), true);
    assert.equal(has(lazy, AUTOMOD_TIMEOUT), true);
    assert.equal(has(lazy, AUTOMOD_PRIORITY), true);
});

test('the deferred module is substantial, not incidental', () => {
    const deferredBytes = sizeOf(AUTOMOD) + sizeOf(AUTOMOD_TIMEOUT) + sizeOf(AUTOMOD_PRIORITY);
    assert.ok(deferredBytes > 35_000,
        `only ${deferredBytes} bytes deferred; expected the AutoMod graph to exceed 35 KB`);
    assert.ok(sizeOf(AUTOMOD) > 30_000, 'AutoMod editor should stay a large module');
});
