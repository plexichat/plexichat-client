// @ts-check
/**
 * PlexiSum renderer behavior in the suite shell.
 *
 * Univer is the default spreadsheet renderer: the workspace auto-mounts it
 * after the first viewport seeds data and falls back to the classic grid on
 * failure or when the user persists the classic preference. These tests drive
 * both renderers against mocked Sum API responses (viewport reads, operation
 * writes, presence heartbeats) and verify the permission-aware read-only
 * surface.
 */
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks, injectRemoteSumOp } = require('./helpers.cjs');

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
        // The toggle label reflects the ACTIVE renderer (what switching does).
        await expect(page.locator('.plexisum-toolbar button', { hasText: 'Grid' }).first()).toBeVisible();
        // The mocked viewport was honored: revision advanced to the store value.
        await expect(page.locator('.plexisum-revision')).toHaveText('Rev 4');
    });

    test('honors a persisted classic-grid preference and renders seeded cells', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            localStorage: { 'plexisum.renderer': 'grid' },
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
        await expect(page.locator('.plexisum-grid')).toBeVisible();
        // The seeded cell renders through the classic grid's DOM surface.
        await expect(page.locator('.plexisum-data-cell[data-row="0"][data-column="0"]')).toHaveText('42');
        await expect(page.locator('.plexisum-revision')).toHaveText('Rev 4');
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
            // Classic grid so the merged cells are assertable via the DOM.
            localStorage: { 'plexisum.renderer': 'grid' },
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
        await expect(page.locator('.plexisum-grid')).toBeVisible();
        await expect(page.locator('.plexisum-data-cell[data-row="0"][data-column="0"]')).toHaveText('42');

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
        await expect(page.locator('.plexisum-data-cell[data-row="0"][data-column="0"]')).toHaveText('777');
        await expect(page.locator('.plexisum-revision')).toHaveText('Rev 5');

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
        await expect(page.locator('.plexisum-data-cell[data-row="0"][data-column="0"]')).toHaveText('42');
        await expect(page.locator('.plexisum-revision')).toHaveText('Rev 6');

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
        await expect(page.locator('.plexisum-data-cell[data-row="0"][data-column="0"]')).toHaveText('42');
        await expect(page.locator('.plexisum-revision')).toHaveText('Rev 6');
    });
});
