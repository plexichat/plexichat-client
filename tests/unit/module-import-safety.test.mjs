/**
 * Repo-wide guard: every client module must survive being imported.
 *
 * The server repo sweeps its whole tree the same way (see
 * plexichat/src/tests/unit/test_module_import_safety.py). Here the analogue is
 * to import every module under src/js in a browser-like environment and fail if
 * any of them throws. An import-time crash is the worst kind for this codebase:
 * the module that throws takes its whole import graph with it, so a single
 * null dereference in a shared module blanks an entire page with no obvious
 * culprit.
 *
 * The environment is happy-dom, installed onto globalThis before the sweep, and
 * the resolver hook (extensionless-imports.mjs) applies the three bundler
 * behaviours Node ESM does not: extensionless specifiers, directory index
 * resolution, and stylesheet imports.
 *
 * The sweep is non-vacuous: a second test imports a freshly written module that
 * throws at import time and asserts the collector reported it, so a green first
 * test proves the detection path works rather than returning an empty list.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const here = dirname(fileURLToPath(import.meta.url));
const SRC_JS = resolve(here, '../../src/js');

// The globals a browser module may reasonably reach for while it is being
// evaluated. Taken from the live window so each one carries happy-dom's
// implementation rather than a hand-rolled stub.
const BROWSER_GLOBALS = [
    'document',
    'navigator',
    'location',
    'history',
    'localStorage',
    'sessionStorage',
    'getComputedStyle',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'MutationObserver',
    'ResizeObserver',
    'IntersectionObserver',
    'HTMLElement',
    'customElements',
    'Node',
    'Event',
    'CustomEvent',
    'WebSocket',
    'fetch',
];

function installBrowserGlobals(win) {
    // `window` and `navigator` are accessor-only on globalThis, so assignments
    // silently fail; define them instead.
    const define = (key, value) => {
        try {
            Object.defineProperty(globalThis, key, {
                value,
                writable: true,
                configurable: true,
            });
        } catch {
            // Not every realm allows redefining every builtin; skip it.
        }
    };
    define('window', win);
    for (const key of BROWSER_GLOBALS) {
        if (win[key] !== undefined) define(key, win[key]);
    }
}

function discoverModules(root) {
    const found = [];
    for (const entry of readdirSync(root, { withFileTypes: true })) {
        const path = join(root, entry.name);
        if (entry.isDirectory()) {
            if (entry.name === '__pycache__') continue;
            found.push(...discoverModules(path));
        } else if (entry.name.endsWith('.js')) {
            found.push(path);
        }
    }
    return found.sort();
}

// A distinct query string per sweep gives every module a fresh instance bound
// to the globals installed just before it, instead of reusing a cached one
// whose import already ran against a different window.
let sweep = 0;

// Import a bounded number of unrelated modules at once. The sweep cares about
// each module's own import graph, not about the order modules are visited, so
// overlapping them lets V8 compile and link in parallel instead of paying that
// cost once per module -- the sequential sweep measured ~5s of nominal work and
// tripped the 5s slow-test ceiling whenever the runner was busy. Failures keep
// their file order because each import writes back to its own slot.
const IMPORT_CONCURRENCY = 8;

async function importAll(files) {
    const failures = new Array(files.length).fill(null);
    let next = 0;
    const worker = async () => {
        while (next < files.length) {
            const index = next;
            next += 1;
            const file = files[index];
            const specifier = `${pathToFileURL(file).href}?import-safety=${sweep}`;
            try {
                await import(specifier);
            } catch (err) {
                failures[index] =
                    `${relative(SRC_JS, file)}: ${err?.name ?? 'Error'}: ${err?.message ?? err}`;
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(IMPORT_CONCURRENCY, files.length) }, worker));
    return failures.filter((failure) => failure !== null);
}

test('every client module imports in a browser-like environment', async () => {
    const win = new Window({ url: 'https://plexichat.com/' });
    installBrowserGlobals(win);

    const modules = discoverModules(SRC_JS);

    // Guard against a vacuous pass: if discovery silently found nothing the
    // assertion below would hold trivially.
    assert.ok(
        modules.length > 300,
        `only ${modules.length} modules discovered - the sweep is not looking where it should`,
    );

    // The branding banner in app.js and the module-level notices elsewhere are
    // deliberate, so silence the console around the sweep to keep the run
    // readable. Only thrown exceptions matter here.
    const realLog = console.log;
    const realInfo = console.info;
    console.log = () => {};
    console.info = () => {};
    sweep += 1;
    let failures;
    try {
        failures = await importAll(modules);
    } finally {
        console.log = realLog;
        console.info = realInfo;
    }

    assert.equal(
        failures.length,
        0,
        `these modules throw while being imported:\n${failures.join('\n')}`,
    );
});

test('the sweep reports a module that throws on import', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'import-probe-'));
    const probe = join(dir, 'broken-probe.js');
    writeFileSync(probe, "throw new Error('probe: import-time failure');\n");

    sweep += 1;
    const failures = await importAll([probe]);

    assert.equal(failures.length, 1);
    assert.match(failures[0], /probe: import-time failure/);
});
