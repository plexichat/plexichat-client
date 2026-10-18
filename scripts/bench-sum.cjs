// @ts-check
/**
 * PlexiSum renderer benchmark harness.
 *
 * Usage:  node scripts/bench-sum.cjs
 *         BENCH_REPS=5 node scripts/bench-sum.cjs    (workspace-mount reps)
 *         BENCH_PREVIEW=1 node scripts/bench-sum.cjs (production build)
 *         BENCH_MEMORY=1 node scripts/bench-sum.cjs  (heap during pan/scroll)
 *
 * Requires installed Playwright browsers. Spawns a Vite dev server on :5199
 * (or `vite preview` on the production bundle when BENCH_PREVIEW=1) and
 * measures the real Univer adapter through the REAL workspace:
 *
 *   1. workspace mount -> first interactive canvas (p50/p95 over N reps)
 *   2. wheel-scroll responsiveness: trusted mouse-wheel input over the live
 *      sheet canvas with animation-frame fps plus frame-time p50/p95, and a
 *      viewport-scroll readback proving the input actually moved the sheet
 *   3. sparse remote delta (1k cells) through the adapter's applyRemoteOp
 *      path, plus an in-engine read-back proving the batched write never
 *      blanks untouched cells in its bounding box (dev-server only)
 *   4. DPR probe at 3x devicePixelRatio with the renderer pixel-ratio cap
 *      off vs on — proves the cap shrinks the canvas backing store and cuts
 *      frame p95 on hi-DPI displays (dev-server only)
 *
 * BENCH_PREVIEW=1 runs the workspace-level metrics (mount + scroll +
 * memory) against the built bundle for real-world numbers; adapter-level
 * metrics (which import source modules) are skipped.
 *
 * BENCH_MEMORY=1 launches Chromium with --enable-precise-memory-info and
 * measures usedJSHeapSize around an 8 s pan/scroll session in the real
 * workspace, then verifies the engine is disposed (canvas count returns to
 * zero) when the renderer is switched back to the classic grid.
 *
 * Environment and raw numbers are printed as JSON so they can be recorded
 * alongside any run. Headless SwiftShader numbers are a lower bound for
 * real-device runs — record the environment with every run.
 */
'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { authenticateWithMocks } = require('../tests/e2e/helpers.cjs');

const PORT = 5199;
const BASE = `http://127.0.0.1:${PORT}`;
const MOUNT_REPS = Math.max(1, Number(process.env.BENCH_REPS || 3));
const PREVIEW_MODE = process.env.BENCH_PREVIEW === '1';
const MEMORY_MODE = process.env.BENCH_MEMORY === '1';

function runBuild() {
    return new Promise((resolve, reject) => {
        let settled = false;
        const build = spawn('npm', ['run', 'build'], {
            cwd: path.join(__dirname, '..'),
            // The bench prints its own BENCH JSON; the build log would drown
            // it, so let the child inherit stderr but stay off stdout.
            stdio: ['ignore', 'ignore', 'inherit'],
        });
        build.on('exit', (code) => {
            if (settled) return;
            settled = true;
            if (code === 0) resolve();
            else reject(new Error(`vite build exited with code ${code}`));
        });
        build.on('error', (error) => {
            if (settled) return;
            settled = true;
            reject(error);
        });
    });
}

const WORKBOOK = {
    id: 'workbook-1',
    title: 'Benchmark workbook',
    scope: 'personal',
    current_revision: 4,
    sheets: [{ id: 'sheet-1', name: 'Sheet 1', position: 0 }],
};

// A bounded but non-trivial viewport for the workspace-level mount metric
// (200 x 40 is the adapter's default seed cap).
function buildViewportCells(rows, cols) {
    const cells = [];
    for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
            cells.push({
                row,
                column: col,
                value_type: 'number',
                value: row * cols + col,
                style: null,
                revision: 4,
            });
        }
    }
    return cells;
}

const p50 = (xs) => {
    const sorted = [...xs].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
};
const p95 = (xs) => {
    const sorted = [...xs].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
};
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const round = (n) => Math.round(n * 100) / 100;

async function waitForServer(url, timeoutMs = 60000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const response = await fetch(url);
            if (response.ok) return;
        } catch {
            // not up yet
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error(`vite dev server did not become ready at ${url}`);
}

async function benchWorkspaceMount(browser) {
    const context = await browser.newContext({ baseURL: BASE });
    const page = await context.newPage();
    // Warm the dev server's on-demand transforms (the whole app + the lazy
    // Univer chunk) so the timed reps measure the app, not Vite's compiler.
    await page.goto(`${BASE}/app.html`).catch(() => {});
    const samples = [];
    for (let i = 0; i < MOUNT_REPS; i += 1) {
        await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                sumWorkbooks: [WORKBOOK],
                sumCells: {
                    'workbook-1': {
                        revision: 4,
                        'sheet-1': buildViewportCells(200, 40),
                    },
                },
            },
        });
        const started = Date.now();
        await page.goto(`${BASE}/app.html#app=plexisum&workbook=workbook-1`);
        // First interactive frame: the engine's canvas is attached and the
        // revision badge shows the seeded viewport was applied.
        await page
            .locator('.plexisum-univer-host canvas')
            .first()
            .waitFor({ state: 'attached', timeout: 90000 });
        await page
            .locator('.plexisum-revision')
            .first()
            .waitFor({ state: 'visible', timeout: 90000 });
        samples.push(Date.now() - started);
    }
    await page.close();
    await context.close();
    return {
        reps: MOUNT_REPS,
        samples,
        p50: round(p50(samples)),
        p95: round(p95(samples)),
        avg: round(avg(samples)),
    };
}

/**
 * Measure a wheel-scroll session in the REAL workspace (the page must have
 * the workspace mounted and the Univer test hook enabled). Scrolls the main
 * sheet canvas into view, clicks it to focus the sheet (the sheets scroll
 * controller ignores wheel until FOCUSING_SHEET is set), drives trusted
 * mouse-wheel input for `durationMs`, and samples animation frames. The
 * handle's getScrollPosition() proves the viewport actually moved.
 */
async function measureScrollSession(page, durationMs) {
    // Scroll the largest canvas into the visible viewport and wait for it to
    // have real size (the engine canvas mounts at 0 until the layout chain
    // settles; without this, pointer input lands outside the viewport).
    await page.evaluate(() => {
        const canvases = Array.from(document.querySelectorAll('.plexisum-univer-host canvas'));
        const main = canvases.reduce((a, b) => (a.width * a.height > b.width * b.height ? a : b), canvases[0]);
        if (main) main.scrollIntoView({ block: 'center' });
    });
    await page.waitForFunction(() => {
        const canvases = Array.from(document.querySelectorAll('.plexisum-univer-host canvas'));
        const main = canvases.reduce((a, b) => (a.width * a.height > b.width * b.height ? a : b), canvases[0]);
        if (!main) return false;
        const rect = main.getBoundingClientRect();
        return rect.width > 100 && rect.height > 50 && rect.top >= 0 && rect.bottom <= window.innerHeight;
    }, null, { timeout: 30000 });

    const canvasCount = await page.locator('.plexisum-univer-host canvas').count();
    let largestIndex = 0;
    let largestArea = -1;
    for (let i = 0; i < canvasCount; i += 1) {
        const box = await page.locator('.plexisum-univer-host canvas').nth(i).boundingBox();
        const area = box ? box.width * box.height : 0;
        if (area > largestArea) {
            largestArea = area;
            largestIndex = i;
        }
    }
    const main = page.locator('.plexisum-univer-host canvas').nth(largestIndex);
    await main.scrollIntoViewIfNeeded();
    const box = await main.boundingBox();
    // A null box means the canvas left the layout (detached or zero-size),
    // which would make every downstream metric garbage. Fail loudly with a
    // descriptive error instead of silently reporting zeros.
    if (!box) {
        throw new Error('Bench: main sheet canvas has no bounding box (layout collapsed?)');
    }
    // The canvas backing store in device pixels (what the engine actually
    // fills each frame) — distinct from the CSS-pixel bounding box. At 3x
    // devicePixelRatio the uncapped store is 9x the capped store's pixel
    // count; this is the exact number the DPR cap is meant to shrink.
    const backingStore = await main.evaluate((canvas) => `${canvas.width}x${canvas.height}`);
    // Guard against the Univer child-index layout CSS silently regressing
    // (the canvas collapsing back to a 0-height strip). The workspace runs
    // at 1400x1000, so a healthy main canvas is several hundred px tall;
    // anything under 150px means the layout chain collapsed again.
    const canvasHeightOk = box.height >= 150;
    const centerX = box.x + box.width / 2;
    const centerY = box.y + box.height / 2;
    await page.mouse.move(centerX, centerY);
    // Focus the sheet so the scroll controller accepts wheel input.
    await page.mouse.click(centerX, centerY);
    await page.waitForTimeout(200);

    // Frame sampler.
    await page.evaluate(() => {
        window.__benchFrames = [];
        if (window.__benchRaf) cancelAnimationFrame(window.__benchRaf);
        const sample = (t) => {
            window.__benchFrames.push(t);
            window.__benchRaf = requestAnimationFrame(sample);
        };
        window.__benchRaf = requestAnimationFrame(sample);
    });

    const readScroll = () => page.evaluate(() => {
        const handle = window.__plexisumSumHandle;
        if (!handle || typeof handle.getScrollPosition !== 'function') return null;
        return handle.getScrollPosition();
    });
    const scrollBefore = await readScroll();

    let wheelFired = 0;
    const started = Date.now();
    while (Date.now() - started < durationMs) {
        await page.mouse.wheel(0, 120);
        wheelFired += 1;
        await page.waitForTimeout(30);
    }
    const scrollAfter = await readScroll();

    const frames = await page.evaluate(() => {
        if (window.__benchRaf) cancelAnimationFrame(window.__benchRaf);
        const values = window.__benchFrames || [];
        delete window.__benchFrames;
        delete window.__benchRaf;
        return values;
    });
    const elapsed = durationMs / 1000;
    const intervals = [];
    for (let i = 1; i < frames.length; i += 1) {
        intervals.push(frames[i] - frames[i - 1]);
    }
    intervals.sort((a, b) => a - b);
    const p = (q) => intervals.length
        ? intervals[Math.min(intervals.length - 1, Math.floor(intervals.length * q))]
        : 0;
    const scrollDelta = scrollBefore && scrollAfter
        ? Math.abs(scrollAfter.y - scrollBefore.y) + Math.abs(scrollAfter.x - scrollBefore.x)
        : null;
    return {
        fps: round(frames.length / elapsed),
        frameMsP50: round(p(0.5)),
        frameMsP95: round(p(0.95)),
        wheelFired,
        canvasBacking: `${Math.round(box.width)}x${Math.round(box.height)}`,
        backingStore,
        // MUST stay true: flags the workspace layout collapsing the sheet
        // canvas (Univer child-index CSS drift) so a bench run fails loudly.
        canvasHeightOk,
        scrollDelta: round(scrollDelta),
    };
}

/** Mount the real workspace for a metric session (dev or preview builds). */
async function openWorkbook(browser, { viewport, deviceScaleFactor, localStorage } = {}) {
    const context = await browser.newContext({
        baseURL: BASE,
        viewport: viewport || { width: 1400, height: 1000 },
        deviceScaleFactor: deviceScaleFactor || 1,
    });
    const page = await context.newPage();
    await authenticateWithMocks(page, {
        localStorage,
        api: {
            servers: [],
            relationships: [],
            sumWorkbooks: [WORKBOOK],
            sumCells: {
                'workbook-1': {
                    revision: 4,
                    'sheet-1': buildViewportCells(200, 40),
                },
            },
        },
    });
    await page.goto(`${BASE}/app.html#app=plexisum&workbook=workbook-1`);
    await page
        .locator('.plexisum-univer-host canvas')
        .first()
        .waitFor({ state: 'attached', timeout: 90000 });
    await page.waitForTimeout(800);
    return { context, page };
}

async function benchScrollWorkspace(browser) {
    const { context, page } = await openWorkbook(browser, {
        localStorage: { 'plexisum.test-hook': '1' },
    });
    const scroll = await measureScrollSession(page, 3000);
    await page.close();
    await context.close();
    return scroll;
}

/**
 * DPR fill-rate probe. Runs the real workspace at 3x devicePixelRatio
 * (retina simulation) twice: renderer pixel-ratio cap off vs on. Reports fps
 * + frame-time p50/p95 with real wheel input and the canvas backing-store
 * size, proving the cap shrinks the backing store and cuts frame p95.
 */
async function benchDprProbe(browser) {
    if (PREVIEW_MODE) {
        return { skipped: 'DPR probe runs against the dev server (omit BENCH_PREVIEW)' };
    }
    async function session(maxPixelRatio) {
        const { context, page } = await openWorkbook(browser, {
            deviceScaleFactor: 3,
            localStorage: {
                'plexisum.test-hook': '1',
                'plexisum.maxPixelRatio': String(maxPixelRatio),
            },
        });
        const metrics = await measureScrollSession(page, 2500);
        const backing = metrics.backingStore || metrics.canvasBacking;
        await page.close();
        await context.close();
        return { ...metrics, maxPixelRatio, backing };
    }
    const uncapped = await session(0);
    const capped = await session(1);
    return {
        dpr: 3,
        uncapped,
        capped,
        fpsSpeedup: round(capped.fps / Math.max(1, uncapped.fps)),
        frameP95ReductionPct: round(
            (1 - capped.frameMsP95 / Math.max(0.001, uncapped.frameMsP95)) * 100,
        ),
    };
}

async function benchAdapterLevel(browser) {
    // The adapter-level metrics import the SOURCE renderer module directly
    // (unhashed dev path). The production bundle hashes its chunk paths, so
    // these metrics only run against the dev server.
    if (PREVIEW_MODE) {
        return {
            skipped: 'adapter-level metrics import source modules and require the dev server (omit BENCH_PREVIEW)',
        };
    }
    const context = await browser.newContext({ baseURL: BASE });
    const page = await context.newPage();
    await page.goto(`${BASE}/robots.txt`).catch(() => {});
    await page.setContent(
        '<!doctype html><html><body><div id="host" style="width:1200px;height:700px"></div></body></html>',
    );
    const result = await page.evaluate(async () => {
        const round = (n) => Math.round(n * 100) / 100;
        // vite.config.js sets root: "src", so source modules live under /js.
        const { mountUniverRenderer } = await import(
            '/js/suite/apps/plexisum/univer-renderer.js'
        );

        const rows = 2500;
        const cols = 40;
        const cells = [];
        for (let row = 0; row < rows; row += 1) {
            for (let col = 0; col < cols; col += 1) {
                cells.push({
                    row,
                    column: col,
                    value_type: 'number',
                    value: row * cols + col,
                    style: null,
                    revision: 1,
                });
            }
        }

        const mountStart = performance.now();
        const handle = await mountUniverRenderer(document.getElementById('host'), {
            viewport: { cells },
            workbookId: 'bench-1',
            sheetId: 'sheet-1',
            readOnly: false,
            onEdit: () => {},
            maxSeedRows: rows,
            maxSeedColumns: cols,
        });
        const mountMs = performance.now() - mountStart;

        // Sparse remote delta through the adapter's real applyRemoteOp path:
        // 1k cells written in ONE batched command.
        const opCells = [];
        for (let row = 0; row < 100; row += 1) {
            for (let col = 0; col < 10; col += 1) {
                opCells.push({
                    row,
                    column: col,
                    value_type: 'number',
                    value: row + col,
                    style: null,
                    revision: 2,
                });
            }
        }
        const applyStart = performance.now();
        handle.applyRemoteOp({
            op: { sheet_id: 'sheet-1', operation_type: 'set_cell', cells: opCells },
        });
        const apply1kMs = round(performance.now() - applyStart);

        // Sparse-write verification: mount a second engine with seeded cells,
        // apply a delta whose bounding box spans untouched cells, and read
        // every cell back through the facade. A dense-write bug would blank
        // the untouched seeded/empty cells inside the box.
        document.getElementById('host').innerHTML = '';
        const seedCells = [
            { row: 0, column: 0, value_type: 'number', value: 42, style: null, revision: 1 },
            { row: 0, column: 5, value_type: 'text', value: 'seed', style: null, revision: 1 },
            { row: 10, column: 0, value_type: 'number', value: 3.14, style: null, revision: 1 },
        ];
        const sparseHandle = await mountUniverRenderer(document.getElementById('host'), {
            viewport: { cells: seedCells },
            workbookId: 'bench-2',
            sheetId: 'sheet-1',
            readOnly: false,
            onEdit: () => {},
        });
        sparseHandle.applyRemoteOp({
            op: {
                sheet_id: 'sheet-1',
                operation_type: 'set_cell',
                cells: [
                    { row: 0, column: 0, value_type: 'number', value: 777, style: null, revision: 2 },
                    { row: 2, column: 2, value_type: 'text', value: 'x', style: null, revision: 2 },
                    { row: 0, column: 5, value_type: 'number', value: 888, style: null, revision: 2 },
                ],
            },
        });
        const blankish = (v) => v === null || v === undefined || v === '';
        const sparseWrite = {
            writtenA1: sparseHandle.getCellValue(0, 0),
            writtenC3: sparseHandle.getCellValue(2, 2),
            writtenF1: sparseHandle.getCellValue(0, 5),
            untouchedSeeded: sparseHandle.getCellValue(10, 0),
            untouchedEmptyB1: sparseHandle.getCellValue(0, 1),
            untouchedEmptyA2: sparseHandle.getCellValue(1, 0),
            passed:
                sparseHandle.getCellValue(0, 0) === 777
                && sparseHandle.getCellValue(2, 2) === 'x'
                && sparseHandle.getCellValue(0, 5) === 888
                && sparseHandle.getCellValue(10, 0) === 3.14
                && blankish(sparseHandle.getCellValue(0, 1))
                && blankish(sparseHandle.getCellValue(1, 0)),
        };
        sparseHandle.dispose();
        handle.dispose();
        return { rows, cols, mountMs: round(mountMs), apply1kMs, sparseWrite };
    });
    await page.close();
    await context.close();
    return result;
}

/**
 * Heap benchmark (BENCH_MEMORY=1). Runs against the real workspace (works in
 * dev and preview builds): seeds a 500x20 viewport, churns an 8 s wheel
 * pan/scroll session, samples usedJSHeapSize around it, then switches to the
 * classic grid and verifies the Univer engine was fully disposed (no canvas
 * left behind) and its heap is released.
 */
async function benchMemory(browser) {
    const context = await browser.newContext({ baseURL: BASE });
    const page = await context.newPage();
    await page.goto(`${BASE}/app.html`).catch(() => {});
    await authenticateWithMocks(page, {
        api: {
            servers: [],
            relationships: [],
            sumWorkbooks: [WORKBOOK],
            sumCells: {
                'workbook-1': {
                    revision: 0,
                    'sheet-1': buildViewportCells(500, 20),
                },
            },
        },
    });
    await page.goto(`${BASE}/app.html#app=plexisum&workbook=workbook-1`);
    await page
        .locator('.plexisum-univer-host canvas')
        .first()
        .waitFor({ state: 'attached', timeout: 90000 });
    await page
        .locator('.plexisum-revision')
        .first()
        .waitFor({ state: 'visible', timeout: 90000 });
    // Let the engine settle before the baseline sample.
    await page.waitForTimeout(500);

    const heap = () => page.evaluate(() => {
        const memory = window.performance && window.performance.memory;
        return memory ? memory.usedJSHeapSize : null;
    });
    const before = await heap();

    // Pan/scroll churn: frequent small wheel steps plus occasional large
    // jumps that force new row ranges through the render pipeline. Target the
    // LARGEST canvas (the main sheet, not the formula-bar canvas that comes
    // first in DOM order) so the synthetic events actually scroll the sheet.
    await page.evaluate(async () => {
        const canvases = Array.from(document.querySelectorAll('.plexisum-univer-host canvas'));
        const canvas = canvases.reduce(
            (a, b) => (a.width * a.height > b.width * b.height ? a : b),
            canvases[0],
        );
        const drive = setInterval(() => {
            if (!canvas) return;
            canvas.dispatchEvent(
                new WheelEvent('wheel', { deltaY: 180, bubbles: true, cancelable: true }),
            );
            if (Math.random() > 0.6) {
                canvas.dispatchEvent(
                    new WheelEvent('wheel', { deltaY: 1200, bubbles: true, cancelable: true }),
                );
            }
        }, 40);
        await new Promise((resolve) => setTimeout(resolve, 8000));
        clearInterval(drive);
    });
    const afterSession = await heap();

    // Switch to the classic grid: the engine must be disposed — no canvas
    // left in the DOM and the engine's heap released.
    await page
        .locator('.plexisum-toolbar button[aria-label="Switch spreadsheet renderer"]')
        .click();
    await page.locator('.plexisum-grid').waitFor({ state: 'visible', timeout: 15000 });
    const canvasesLeft = await page.evaluate(() => document.querySelectorAll('canvas').length);
    // Let the engine's async teardown finish, then force GC twice so the
    // final sample measures true dispose recovery, not deferred collection.
    await page.waitForTimeout(500);
    await page.evaluate(() => {
        if (typeof window.gc === 'function') {
            window.gc();
            window.gc();
        }
    });
    await page.waitForTimeout(200);
    const afterDispose = await heap();

    await page.close();
    await context.close();
    return {
        heapBeforeMB: round((before || 0) / 1048576),
        heapAfterSessionMB: round((afterSession || 0) / 1048576),
        heapAfterDisposeMB: round((afterDispose || 0) / 1048576),
        sessionGrowthMB: round(((afterSession || 0) - (before || 0)) / 1048576),
        // Negative = heap released after dispose; positive = still retained.
        disposeRecoveryMB: round(((afterDispose || 0) - (afterSession || 0)) / 1048576),
        // Two forced GC passes ran before the after-dispose sample.
        gcForced: true,
        canvasesAfterDispose: canvasesLeft,
    };
}

async function main() {
    let serverProcess;
    if (PREVIEW_MODE) {
        // Production-build run: `vite build` first, then serve dist/ with
        // `vite preview` on the same port (mirrors the e2e web server).
        await runBuild();
        serverProcess = spawn(
            'npx',
            ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
            {
                cwd: path.join(__dirname, '..'),
                stdio: 'ignore',
                detached: true,
            },
        );
    } else {
        // Dev-server run: source modules importable for the adapter-level
        // metrics. detached + process-group kill: SIGTERM to the npx wrapper
        // alone can orphan the actual vite child, which would then hold
        // --strictPort.
        serverProcess = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {
            cwd: path.join(__dirname, '..'),
            stdio: 'ignore',
            detached: true,
        });
    }
    const exited = new Promise((resolve) => serverProcess.on('exit', resolve));
    let browser = null;
    try {
        await waitForServer(`${BASE}/robots.txt`);
        const launchArgs = [
            '--use-gl=swiftshader',
            '--enable-unsafe-swiftshader',
            '--disable-dev-shm-usage',
        ];
        if (MEMORY_MODE) {
            launchArgs.push('--enable-precise-memory-info');
            // usedJSHeapSize only reflects unreachable memory after a GC
            // pass; without --expose-gc the after-dispose sample can read
            // HIGHER than the session sample (deferred collection), which
            // makes the dispose check look like a leak. Force two GC passes
            // before the final sample so recovery is measured honestly.
            launchArgs.push('--js-flags=--expose-gc');
        }
        browser = await chromium.launch({ headless: true, args: launchArgs });

        const workspace = await benchWorkspaceMount(browser);
        const scroll = await benchScrollWorkspace(browser);
        const adapter = await benchAdapterLevel(browser);
        const dprProbe = await benchDprProbe(browser);
        const memory = MEMORY_MODE ? await benchMemory(browser) : null;
        const browserVersion = browser.version();

        console.log(
            'BENCH',
            JSON.stringify(
                {
                    environment: {
                        browser: `chromium ${browserVersion}`,
                        headless: true,
                        node: process.version,
                        platform: `${process.platform}/${process.arch}`,
                        server: PREVIEW_MODE ? 'vite preview (production build)' : 'vite dev (unminified)',
                        swiftshader: true,
                        viewport: '1400x1000 (scroll metrics) / 1280x720 (mount)',
                        memoryMode: MEMORY_MODE,
                    },
                    workspaceMountMs: workspace,
                    scrollWorkspace: scroll,
                    adapterLevel: adapter,
                    dprProbe,
                    memory,
                },
                null,
                2,
            ),
        );
        // The workspace-layout guard must be loud: if the sheet canvas ever
        // collapses again (Univer child-index CSS drift), fail the run with a
        // clear exit code instead of printing a misleading BENCH JSON. Check
        // every scroll session — the primary workspace session AND both DPR
        // probe sessions (capped + uncapped) — so a regression that only
        // manifests at another pixel ratio still fails the run.
        const sessions = [scroll, dprProbe?.uncapped, dprProbe?.capped];
        const collapsed = sessions.find((s) => s && s.canvasHeightOk === false);
        if (collapsed) {
            console.error(
                'BENCH FAIL: sheet canvas collapsed in the workspace layout '
                + `(height ${collapsed.canvasBacking || 'unknown'} < 150px). `
                + 'Check the Univer child-index rules in plexisum-univer.css.',
            );
            process.exitCode = 1;
        }
    } finally {
        if (browser) await browser.close().catch(() => {});
        try {
            process.kill(-serverProcess.pid);
        } catch {
            serverProcess.kill('SIGTERM');
        }
        await exited.catch(() => {});
    }
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
