// @ts-check
/**
 * PlexiSum renderer behavior in the suite shell.
 *
 * Univer is the ONLY spreadsheet renderer: the workspace auto-mounts it after
 * the first viewport seeds data and paints everything to canvas. These tests
 * drive the engine against mocked Sum API responses (viewport reads, operation
 * writes, presence heartbeats) and verify the permission-aware read-only
 * surface. Cell values are asserted through the opt-in test hook
 * (plexisum.test-hook) because the engine paints to canvas, not the DOM.
 */
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks, injectRemoteSumOp, largestSumCanvasBox, sumCanvasGeometry, formatSumCanvasGeometry, MIN_SUM_CANVAS_HEIGHT } = require('./helpers.cjs');

const REVENUE_WORKBOOK = {
    id: 'workbook-1',
    title: 'Revenue model',
    scope: 'personal',
    current_revision: 4,
    sheets: [{ id: 'sheet-1', name: 'Sheet 1', position: 0 }],
};

test.describe('PlexiSum renderer', () => {
    test('mounts the Univer renderer by default and seeds the viewport', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                sumWorkbooks: [REVENUE_WORKBOOK],
                sumCells: {
                    'workbook-1': {
                        revision: 4,
                        'sheet-1': {
                            '0:0': { row: 0, column: 0, value_type: 'number', value: 42, style: null, revision: 4 },
                            '1:0': { row: 1, column: 0, value_type: 'text', value: 'hello', style: null, revision: 4 },
                        },
                    },
                },
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexisum&workbook=workbook-1');
        await expect(page.locator('.plexisuite-domain-workspace')).toContainText('Revenue model');

        // The Univer chunk is lazy-loaded (code-split), so allow time for the
        // dynamic import plus engine boot before asserting the host engaged.
        await expect(page.locator('.plexisum-univer-host')).toBeVisible({ timeout: 45000 });
        await expect(page.locator('.plexisum-univer-host canvas').first()).toBeAttached({ timeout: 45000 });
        // The sheet canvas must have real size in the workspace layout. This
        // is the guard against the Univer child-index CSS (spacer collapse /
        // sheet-area flex) silently breaking on an engine upgrade: if the
        // canvas ever collapses back to a 0-height strip, this fails loudly.
        // Pick the largest canvas (the main sheet, not the formula bar) by
        // measured area rather than a hardcoded DOM index. The healthy canvas
        // is 177px at the 1280x720 e2e viewport (the toolbar wraps, so the
        // grid host pins at its 320px min-height floor) vs 56px when the
        // layout is collapsed — MIN_SUM_CANVAS_HEIGHT (shared with the mobile
        // spec) sits between them with margin on both sides, so a partial
        // collapse still fails.
        await expect(async () => {
            const geometry = await sumCanvasGeometry(page);
            // Both hosts are floored at 320px above the 760px breakpoint; this
            // is the same floor contract sum-mobile.spec.cjs pins across the
            // narrower widths, so a clobber shows up in whichever viewport the
            // offending stylesheet happens to target.
            const label = formatSumCanvasGeometry(geometry);
            expect(geometry?.hostMinHeight, `univer host floor: ${label}`).toBe('320px');
            expect(geometry?.gridHostMinHeight, `grid host floor: ${label}`).toBe('320px');
            expect(geometry?.largest?.height, label).toBeGreaterThan(MIN_SUM_CANVAS_HEIGHT);
        }).toPass({ timeout: 30000 });
        // The mocked viewport was honored: revision advanced to the store value.
        await expect(page.locator('.plexisum-revision')).toHaveText('Rev 4');
    });

    test('persists freeze panes, validation rules, and comments through the workspace panels', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                sumWorkbooks: [REVENUE_WORKBOOK],
                sumCells: {
                    'workbook-1': {
                        revision: 4,
                        'sheet-1': {
                            '0:0': { row: 0, column: 0, value_type: 'number', value: 42, style: null, revision: 4 },
                        },
                    },
                },
            },
        });
        expect(session.status).toBe(200);
        await page.goto('/app.html#app=plexisum&workbook=workbook-1');
        await expect(page.locator('.plexisum-univer-host canvas').first()).toBeAttached({ timeout: 45000 });

        // Freeze panes: move the selection off the origin so the anchor is
        // non-zero, then click the toolbar Freeze button. The workspace must
        // persist the change through the REST write path (PUT /freeze) and
        // reload the viewport.
        const freezeRequest = page.waitForRequest((req) => req.url().includes('/freeze') && req.method() === 'PUT');
        await page.keyboard.press('ArrowDown');
        await page.getByRole('button', { name: 'Freeze panes' }).click();
        await freezeRequest;

        // Data validation: open the panel, add a whole-number rule over the
        // seeded cell, and assert the mock list reflects it.
        const validationRequest = page.waitForRequest((req) => req.url().includes('/validations') && req.method() === 'POST');
        await page.getByRole('button', { name: 'Data validation rules' }).click();
        await expect(page.locator('.plexisum-panel')).toContainText('Data validation');
        await page.locator('.plexisum-validation-form .val-add').click();
        await validationRequest;
        await expect(page.locator('.plexisum-validation-list')).toContainText('whole');
        // Close the panel so it no longer overlays the toolbar (each panel is
        // a sibling positioned over the workspace chrome).
        await page.locator('.plexisum-panel .plexisum-panel-close').click();
        await expect(page.locator('.plexisum-panel')).toHaveCount(0);

        // Comments: open the panel for the anchor cell and add a comment.
        const commentRequest = page.waitForRequest((req) => req.url().includes('/comments') && req.method() === 'POST');
        await page.getByRole('button', { name: 'Cell comments' }).click();
        await expect(page.locator('.plexisum-panel')).toContainText('Comments on A1');
        await page.locator('.plexisum-comment-form .comment-body').fill('Looks right to me');
        await page.locator('.plexisum-comment-form .comment-add').click();
        await commentRequest;
        await expect(page.locator('.plexisum-comment-list')).toContainText('Looks right to me');
    });

    test('shows the read-only banner when the viewport reports view-only access', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                sumWorkbooks: [REVENUE_WORKBOOK],
                sumCells: {
                    'workbook-1': { can_edit: false },
                },
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexisum&workbook=workbook-1');
        // The viewport read carries server-authoritative permission metadata;
        // once it lands, the workspace surfaces the view-only banner.
        await expect(page.locator('.plexisum-readonly-banner')).toBeVisible({ timeout: 15000 });
        await expect(page.locator('.plexisum-readonly-banner')).toContainText('view-only');
    });

    test('merges a remote collaborator delta and converges after its undo', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            // Test hook: read merged cell values back through the engine
            // (Univer paints to canvas, which the DOM cannot assert on).
            localStorage: { 'plexisum.test-hook': '1' },
            api: {
                servers: [],
                relationships: [],
                sumWorkbooks: [REVENUE_WORKBOOK],
                sumCells: {
                    'workbook-1': {
                        revision: 4,
                        'sheet-1': {
                            '0:0': { row: 0, column: 0, value_type: 'number', value: 42, style: null, revision: 4 },
                        },
                    },
                },
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexisum&workbook=workbook-1');
        await expect(page.locator('.plexisum-univer-host')).toBeVisible({ timeout: 45000 });
        await expect(page.locator('.plexisum-revision')).toHaveText('Rev 4');

        const read = (row, column) => page.evaluate(([r, c]) => {
            const handle = window.__plexisumSumHandle;
            if (!handle || typeof handle.getCellValue !== 'function') {
                throw new Error('PlexiSum test hook unavailable');
            }
            return handle.getCellValue(r, c);
        }, [row, column]);

        // The seeded cell landed in the engine.
        expect(await read(0, 0)).toBe(42);

        // A second client writes 777 to A1 at revision 5; the SUM_OP frame is
        // pushed through the realtime hub exactly like a gateway relay.
        await injectRemoteSumOp(page, 'workbook-1', {
            operation_id: 'remote-write',
            operation_type: 'set_cell',
            sheet_id: 'sheet-1',
            base_revision: 4,
            result_revision: 5,
            cells: [{ row: 0, column: 0, value_type: 'number', value: 777 }],
        });
        await expect(page.locator('.plexisum-revision')).toHaveText('Rev 5');
        await expect(async () => expect(await read(0, 0)).toBe(777)).toPass({ timeout: 10000 });

        // The collaborator undoes its own write — a second delta at revision
        // 6 — and this client converges back to the shared value.
        await injectRemoteSumOp(page, 'workbook-1', {
            operation_id: 'remote-undo',
            operation_type: 'set_cell',
            sheet_id: 'sheet-1',
            base_revision: 5,
            result_revision: 6,
            cells: [{ row: 0, column: 0, value_type: 'number', value: 42 }],
        });
        await expect(page.locator('.plexisum-revision')).toHaveText('Rev 6');
        await expect(async () => expect(await read(0, 0)).toBe(42)).toPass({ timeout: 10000 });

        // A stale redelivery of an already-applied frame is idempotently
        // ignored: the revision watermark never moves backward.
        await injectRemoteSumOp(page, 'workbook-1', {
            operation_id: 'remote-write-stale',
            operation_type: 'set_cell',
            sheet_id: 'sheet-1',
            base_revision: 4,
            result_revision: 5,
            cells: [{ row: 0, column: 0, value_type: 'number', value: 999 }],
        });
        await expect(page.locator('.plexisum-revision')).toHaveText('Rev 6');
        expect(await read(0, 0)).toBe(42);
    });

    test('applies a sparse remote delta without blanking untouched cells', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            // Test hook: exposes the renderer handle so the spec can read
            // cell values back through the engine (Univer paints to canvas,
            // which the DOM cannot assert on).
            localStorage: { 'plexisum.test-hook': '1' },
            api: {
                servers: [],
                relationships: [],
                sumWorkbooks: [REVENUE_WORKBOOK],
                sumCells: {
                    'workbook-1': {
                        revision: 4,
                        'sheet-1': {
                            '0:0': { row: 0, column: 0, value_type: 'number', value: 42, style: null, revision: 4 },
                            '0:5': { row: 0, column: 5, value_type: 'text', value: 'seed', style: null, revision: 4 },
                            '10:0': { row: 10, column: 0, value_type: 'number', value: 3.14, style: null, revision: 4 },
                        },
                    },
                },
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexisum&workbook=workbook-1');
        await expect(page.locator('.plexisum-univer-host')).toBeVisible({ timeout: 45000 });
        await expect(page.locator('.plexisum-revision')).toHaveText('Rev 4');

        // A collaborator writes three sparse cells whose bounding box (A1:F11)
        // spans many untouched cells. The batched single-command write must
        // only touch the cells it carries.
        await injectRemoteSumOp(page, 'workbook-1', {
            operation_id: 'sparse-write',
            operation_type: 'set_cell',
            sheet_id: 'sheet-1',
            base_revision: 4,
            result_revision: 5,
            cells: [
                { row: 0, column: 0, value_type: 'number', value: 777 },
                { row: 2, column: 2, value_type: 'text', value: 'x' },
                { row: 0, column: 5, value_type: 'number', value: 888 },
            ],
        });
        await expect(page.locator('.plexisum-revision')).toHaveText('Rev 5');

        const read = (row, column) => page.evaluate(([r, c]) => {
            const handle = window.__plexisumSumHandle;
            if (!handle || typeof handle.getCellValue !== 'function') {
                throw new Error('PlexiSum test hook unavailable');
            }
            return handle.getCellValue(r, c);
        }, [row, column]);

        // The written cells landed.
        expect(await read(0, 0)).toBe(777);
        expect(await read(2, 2)).toBe('x');
        expect(await read(0, 5)).toBe(888);
        // Cells INSIDE the delta's bounding box (A1:F11) that the delta did
        // not carry are untouched: the seeded cell at A11 (row 10) survives
        // the batched write, and empty cells inside the box stay blank.
        expect(await read(10, 0)).toBe(3.14);
        expect([null, undefined, '']).toContain(await read(0, 1)); // B1 stays blank
        expect([null, undefined, '']).toContain(await read(1, 0)); // A2 stays blank
    });

    test.describe('renderer pixel-ratio cap', () => {
        // Emulate a 2x display so the cap has a real effect to assert: on a
        // 1x headless viewport, window.devicePixelRatio is already 1 and the
        // 1.5 default cap is a no-op. With the test hook forcing maxPixelRatio
        // to 1, an uncapped engine would allocate 2x backing stores.
        test.use({ deviceScaleFactor: 2 });

        test('caps the canvas backing store to the configured maxPixelRatio', async ({ page }) => {
            const { session } = await authenticateWithMocks(page, {
                localStorage: {
                    'plexisum.test-hook': '1',
                    'plexisum.maxPixelRatio': '1',
                },
                api: {
                    servers: [],
                    relationships: [],
                    sumWorkbooks: [REVENUE_WORKBOOK],
                    sumCells: {
                        'workbook-1': {
                            revision: 4,
                            'sheet-1': {
                                '0:0': { row: 0, column: 0, value_type: 'number', value: 42, style: null, revision: 4 },
                            },
                        },
                    },
                },
            });
            expect(session.status).toBe(200);

            await page.goto('/app.html#app=plexisum&workbook=workbook-1');
            await expect(page.locator('.plexisum-univer-host')).toBeVisible({ timeout: 45000 });
            await expect(page.locator('.plexisum-revision')).toHaveText('Rev 4');

            // The main sheet canvas's backing store must match its CSS-px box
            // (1x) instead of the emulated 2x: cap honored at mount. Compare
            // by area ratio so the assertion is robust to layout size.
            await expect(async () => {
                const largest = await largestSumCanvasBox(page);
                if (!largest || !largest.width * largest.height) {
                    expect.fail('No sized PlexiSum canvas found');
                }
                const ratio = (largest.backingWidth * largest.backingHeight) / (largest.width * largest.height);
                // 1x backing: within 30% of the CSS-px box. An uncapped 2x
                // emulation would report ~4x here.
                expect(ratio).toBeLessThan(1.3);
                expect(ratio).toBeGreaterThan(0.6);
            }).toPass({ timeout: 30000 });
        });
    });
});
