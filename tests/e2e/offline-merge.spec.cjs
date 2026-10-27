// @ts-check
/**
 * Offline cold-open + reconnect merge (e2e).
 *
 * Drives the full offline story in a real browser against mocked Sum API
 * responses: a workbook cached in IndexedDB cold-opens while the server is
 * unreachable, a local edit auto-saves as a linked draft, and once the server
 * is reachable again the live workspace surfaces the merge prompt, whose
 * "Merge edits to server" action diffs the draft against its baseline and
 * replays only the edited cell as a set_cell operation.
 *
 * The offline cache is seeded with a real PXSM container (built with
 * node:sqlite + the same header/checksum layout the app's container codec
 * uses) so the SQLite-WASM open path is the genuine one. The workbook GET is
 * 503'd during the offline phase via a spec-level route that hands back to
 * the mock helper once "reconnected".
 */
const { test, expect } = require('@playwright/test');
const { DatabaseSync } = require('node:sqlite');
const { createHash } = require('node:crypto');
const { authenticateWithMocks } = require('./helpers.cjs');

const WORKBOOK_ID = '101';
const REVISION = 2;

const WORKBOOK = {
    id: WORKBOOK_ID,
    title: 'Offline report',
    scope: 'personal',
    current_revision: REVISION,
    sheets: [{ id: 'sheet-1', name: 'Sheet 1', position: 0 }],
};

// Mirrors src/core/suite/sum/schema.py (client-side plexisum-file.js reads it).
const SCHEMA = `
CREATE TABLE sum_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE sum_sheets (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE sum_cells (
    sheet_id TEXT NOT NULL, row_index INTEGER NOT NULL, column_index INTEGER NOT NULL,
    value_type TEXT NOT NULL, value_json TEXT, formula TEXT, style_json TEXT,
    revision INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    PRIMARY KEY (sheet_id, row_index, column_index)
);
CREATE TABLE sum_operations (
    operation_id TEXT PRIMARY KEY, actor_id INTEGER NOT NULL, base_revision INTEGER NOT NULL,
    result_revision INTEGER NOT NULL, operation_type TEXT NOT NULL, payload_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE TABLE sum_freeze (sheet_id TEXT PRIMARY KEY, freeze_rows INTEGER NOT NULL DEFAULT 0, freeze_columns INTEGER NOT NULL DEFAULT 0);
CREATE TABLE sum_validations (
    id TEXT PRIMARY KEY, sheet_id TEXT NOT NULL, row_start INTEGER NOT NULL, row_end INTEGER NOT NULL,
    column_start INTEGER NOT NULL, column_end INTEGER NOT NULL, rule_type TEXT NOT NULL,
    criteria_json TEXT NOT NULL, allow_blank INTEGER NOT NULL DEFAULT 1, message TEXT,
    created_by INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE sum_conditional_formats (
    id TEXT PRIMARY KEY, sheet_id TEXT NOT NULL, row_start INTEGER NOT NULL, row_end INTEGER NOT NULL,
    column_start INTEGER NOT NULL, column_end INTEGER NOT NULL, rule_type TEXT NOT NULL,
    criteria_json TEXT NOT NULL, style_json TEXT NOT NULL, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL
);
`;

/** Build a PXSM container (v1, no compression, no WAL) around a seeded SQLite db. */
async function buildContainerBytes() {
    // The SQLite payload comes from the shared unit-test helper rather than
    // ``DatabaseSync.serialize()``: that method is missing from the Node build
    // the CI Playwright image ships, exactly as tests/unit/test-db.mjs records,
    // so it VACUUMs the seeded database into a standalone file and reads it
    // back. Imported dynamically because this spec is CommonJS.
    const { serializeDb } = await import('../unit/test-db.mjs');
    const db = new DatabaseSync(':memory:');
    db.exec(SCHEMA);
    db.exec(`INSERT INTO sum_meta (key, value) VALUES ('workbook_id', '${WORKBOOK_ID}')`);
    db.exec("INSERT INTO sum_meta (key, value) VALUES ('created_at', '1700000000000')");
    db.exec("INSERT INTO sum_sheets (id, name, position, deleted, created_at, updated_at) VALUES ('sheet-1', 'Sheet 1', 0, 0, 1, 1)");
    db.exec(`INSERT INTO sum_operations (operation_id, actor_id, base_revision, result_revision, operation_type, payload_json, created_at) VALUES ('op1', 1, 0, ${REVISION}, 'set_cell', '{}', 1)`);
    db.exec(`INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) VALUES ('sheet-1', 0, 0, 'number', '10', NULL, NULL, ${REVISION}, 1)`);
    const bytes = serializeDb(db);
    db.close();

    const header = Buffer.alloc(16);
    header.write('PXSM', 0, 'latin1');
    header[4] = 1; // version
    header[5] = 0; // COMPRESS_NONE
    header[6] = 0; // flags
    const digest = createHash('sha256').update(bytes).digest();
    return Buffer.concat([header, bytes, digest]);
}

test.describe('PlexiSum offline merge', () => {
    // This spec drives a whole offline lifecycle in one test: cold open from
    // IndexedDB, edit, auto-save, reload, merge, cache re-stamp. Playwright's
    // 30s default could never accommodate the waits written below it -- the
    // merge prompt alone is allowed 45s -- so on a loaded runner the test died
    // at 30s inside a wait that was still legitimately in progress. The retries
    // then interrupted the reload, which surfaced as "page.reload:
    // net::ERR_ABORTED" and a waitForRequest timeout: three symptoms of one
    // budget problem, not three separate flakes. The deadline is raised to fit
    // the flow; no assertion is relaxed and no wait is shortened.
    test.describe.configure({ timeout: 120000 });

    test('cold-opens from cache, edits offline, and merges back after reconnect', async ({ page }) => {
        const containerBytes = await buildContainerBytes();
        const containerBase64 = containerBytes.toString('base64');

        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                sumWorkbooks: [WORKBOOK],
                sumCells: {
                    [WORKBOOK_ID]: {
                        revision: REVISION,
                        'sheet-1': {
                            '0:0': { row: 0, column: 0, value_type: 'number', value: 10, style: null, revision: REVISION },
                        },
                    },
                },
            },
        });
        expect(session.status).toBe(200);

        // Seed the offline cache with the container on every document load,
        // but never overwrite a record that already exists (the app refreshes
        // it with the synced revision after the merge).
        await page.addInitScript((seed) => {
            const openRequest = indexedDB.open('plexisum-local-cache', 1);
            openRequest.onupgradeneeded = () => {
                const db = openRequest.result;
                if (!db.objectStoreNames.contains('workbooks')) {
                    db.createObjectStore('workbooks', { keyPath: 'id' });
                }
            };
            openRequest.onsuccess = () => {
                const db = openRequest.result;
                const tx = db.transaction('workbooks', 'readonly');
                const get = tx.objectStore('workbooks').get(String(seed.id));
                get.onsuccess = () => {
                    if (get.result) {
                        db.close();
                        return;
                    }
                    const writeTx = db.transaction('workbooks', 'readwrite');
                    writeTx.objectStore('workbooks').put({
                        id: String(seed.id),
                        revision: seed.revision,
                        title: seed.title,
                        updated_at: Date.now(),
                        bytes: new Uint8Array(seed.bytes),
                    });
                    writeTx.oncomplete = () => db.close();
                };
                get.onerror = () => db.close();
            };
            openRequest.onerror = () => {};
        }, {
            id: WORKBOOK_ID,
            revision: REVISION,
            title: 'Offline report',
            bytes: Array.from(containerBytes),
        });

        // Spec-level routes take precedence over the mock helper's catch-all.
        // The workbook file endpoint always serves the container (the live
        // workspace warms the cache with it); the workbook GET is 503'd while
        // offlinePhase is set, then falls through to the mock on reconnect.
        let offlinePhase = true;
        // Requests currently inside this handler. Reloading while the app is
        // still retrying the 503'd workbook GET aborts that request, and
        // Playwright reports the navigation itself as ERR_ABORTED. The count
        // makes "the offline phase has gone quiet" something the test can
        // wait for deterministically instead of guessing with a sleep.
        let inFlight = 0;
        await page.route('**/api/v1/suite/sum/workbooks/101**', async (route) => {
            inFlight += 1;
            try {
                const req = route.request();
                if (req.url().endsWith('/file') && req.method() === 'GET') {
                    return await route.fulfill({
                        status: 200,
                        contentType: 'application/json',
                        body: JSON.stringify({ content: containerBase64 }),
                    });
                }
                if (offlinePhase && req.method() === 'GET') {
                    return await route.fulfill({
                        status: 503,
                        contentType: 'application/json',
                        body: JSON.stringify({ error: { message: 'offline (simulated)' } }),
                    });
                }
                return await route.fallback();
            } finally {
                inFlight -= 1;
            }
        });

        // ── 1. Offline cold-open from the cache ───────────────────────────
        await page.goto('/app.html#app=plexisum&workbook=101');
        await expect(page.locator('.plexisum-local-viewer')).toBeVisible({ timeout: 30000 });
        await expect(page.locator('#plexisuite-recent-title')).toContainText('Workbook (offline copy)');
        // The seeded cell landed in the grid (A1 = 10 from the container).
        await expect(page.locator('td[data-cell="0"]')).toHaveText('10', { timeout: 15000 });

        // ── 2. Edit a cell; the linked draft auto-saves ───────────────────
        await page.locator('.plexisum-formula-input').fill('999');
        await page.locator('.plexisum-formula-input').press('Enter');
        await expect(page.locator('td[data-cell="0"]')).toHaveText('999');
        await expect
            .poll(async () => page.evaluate(() => window.__plexisumLocalDrafts?.listDrafts() ?? []))
            .toHaveLength(1);
        const draft = await page.evaluate(() => window.__plexisumLocalDrafts.listDrafts());
        expect(draft[0]).toMatchObject({ id: WORKBOOK_ID, linked: true });

        // ── 3. Reconnect: the live workspace surfaces the merge prompt ────
        // Let the offline retry loop finish first: the draft is already durable
        // (polled above), and a reload issued mid-request aborts it.
        await expect.poll(() => inFlight, { timeout: 15000 }).toBe(0);
        offlinePhase = false;
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page.locator('.plexisuite-merge-prompt')).toBeVisible({ timeout: 45000 });
        await expect(page.locator('.plexisuite-merge-prompt')).toContainText('Merge edits to server');

        // ── 4. Merge: the draft diff replays as one set_cell operation ────
        const opsRequest = page.waitForRequest((req) => (
            req.url().includes(`/suite/sum/workbooks/${WORKBOOK_ID}/sheets/sheet-1/operations`)
            && req.method() === 'POST'
        ));
        await page.locator('.plexisuite-merge-prompt button.btn-primary').click();

        const ops = await opsRequest;
        const body = ops.postDataJSON();
        expect(body.operation_type).toBe('set_cell');
        expect(body.cells).toEqual(expect.arrayContaining([
            expect.objectContaining({ row: 0, column: 0, value: 999 }),
        ]));

        // ── 5. Synced: banner, draft cleared, cache at the synced revision ─
        await expect(page.locator('.plexisum-local-banner')).toContainText('Merged 1 cell(s)', { timeout: 30000 });
        await expect
            .poll(async () => page.evaluate(() => window.__plexisumLocalDrafts?.listDrafts() ?? []))
            .toHaveLength(0);
        await expect
            .poll(async () => (await page.evaluate((id) => window.__plexisumLocalCache.getCachedWorkbook(id), WORKBOOK_ID))?.revision)
            .toBe(REVISION + 1);
    });
});
