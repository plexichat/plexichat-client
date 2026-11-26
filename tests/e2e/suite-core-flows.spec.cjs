// @ts-check
/**
 * Core PlexiSuite flows driven entirely against mocked Sum/Scribe APIs.
 *
 * These specs complement the renderer/feature specs by covering the three
 * interactions a user performs most often: opening an app from the launcher,
 * editing a cell and having it persist, and finding text in a document. All
 * API traffic is intercepted by authenticateWithMocks, so no backend or
 * network is needed. Run against the vite dev server with PLAYWRIGHT_DEV=1;
 * the specs work against the preview build too.
 *
 * Every wait here is deterministic: Playwright's auto-waiting expectations,
 * waitForURL and waitForRequest. There are no fixed sleeps or network calls.
 */
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

const REVENUE_WORKBOOK = {
    id: 'workbook-1',
    title: 'Revenue model',
    scope: 'personal',
    current_revision: 4,
    sheets: [{ id: 'sheet-1', name: 'Sheet 1', position: 0 }],
};

test.describe('PlexiSuite core flows', () => {
    // A cold vite dev server transforms the whole module graph on first load;
    // give each flow enough headroom (the production preview build is faster).
    test.setTimeout(120000);

    test('the launcher opens an app from the catalog', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [] },
        });
        expect(session.status).toBe(200);

        // The in-app launcher home loads its catalog through the mocked
        // https://example.com API, so no backend is involved.
        await page.goto('/app.html#suite=home');
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiSuite');

        const card = page.locator('.plexisuite-app-card[data-app-id="plexiscribe"]');
        await expect(card).toBeVisible();
        await expect(card).toHaveAttribute('aria-label', /Open PlexiScribe/);
        await card.click();

        await expect(page).toHaveURL(/#app=plexiscribe/);
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiScribe');
    });

    test('a PlexiSum cell edit persists through the operation endpoint', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            // Test hook exposes the renderer handle so a cell write goes
            // through the engine's real command -> onEdit -> persistence path.
            localStorage: { 'plexisum.test-hook': '1' },
            api: {
                servers: [],
                relationships: [],
                sumWorkbooks: [REVENUE_WORKBOOK],
                sumCells: {
                    'workbook-1': {
                        revision: 4,
                        'sheet-1': {
                            '0:0': { row: 0, column: 0, value_type: 'text', value: 'old', style: null, revision: 4 },
                        },
                    },
                },
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexisum&workbook=workbook-1');
        await expect(page.locator('.plexisuite-domain-workspace')).toContainText('Revenue model');
        await expect(page.locator('.plexisum-univer-host')).toBeVisible({ timeout: 45000 });
        await expect(page.locator('.plexisum-revision')).toHaveText('Rev 4');

        const read = (row, column) => page.evaluate(([r, c]) => {
            const handle = window.__plexisumSumHandle;
            if (!handle || typeof handle.getCellValue !== 'function') {
                throw new Error('PlexiSum test hook unavailable');
            }
            return handle.getCellValue(r, c);
        }, [row, column]);
        expect(await read(0, 0)).toBe('old');

        // Drive a real local edit. The workspace batches the write and flushes
        // it to POST .../operations; waitForRequest observes that deterministically.
        const write = page.waitForRequest(
            (req) => req.url().includes('/operations') && req.method() === 'POST',
        );
        await page.evaluate(() => {
            const handle = window.__plexisumSumHandle;
            if (!handle || typeof handle.setCellValue !== 'function') {
                throw new Error('PlexiSum test hook missing setCellValue');
            }
            handle.setCellValue(0, 0, 'Persisted');
        });
        const opRequest = await write;
        const body = opRequest.postDataJSON();
        expect(body.operation_type).toBe('set_cell');
        expect(body.cells).toEqual(expect.arrayContaining([
            expect.objectContaining({ row: 0, column: 0, value: 'Persisted' }),
        ]));

        // The mock store advanced the revision and the engine shows the edit.
        await expect(page.locator('.plexisum-revision')).toHaveText('Rev 5');
        await expect(async () => expect(await read(0, 0)).toBe('Persisted')).toPass({ timeout: 10000 });

        // Persistence means the authoritative store now serves the value on
        // the next viewport read. Re-fetch the mocked viewport deterministically
        // instead of reloading the whole heavy app shell.
        const viewport = await page.evaluate(async () => {
            const res = await fetch('https://example.com/api/v1/suite/sum/workbooks/workbook-1/sheets/sheet-1/viewport');
            return res.json();
        });
        expect(viewport.cells).toEqual(expect.arrayContaining([
            expect.objectContaining({ row: 0, column: 0, value: 'Persisted' }),
        ]));
    });

    test('PlexiScribe find highlights matches and walks them', async ({ page }) => {
        const artifact = {
            id: 'scribe-find-1',
            artifact_type: 'plexiscribe',
            title: 'Find me',
            author_id: 'pw-user',
            payload: {
                document: JSON.stringify({
                    version: 1,
                    document: {
                        content_xml: '<?xml version="1.0" encoding="UTF-8"?><document><p>Hello world</p><p>Hello again</p></document>',
                    },
                }),
            },
        };
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                suiteArtifactsById: { 'scribe-find-1': artifact },
                artifactItems: [artifact],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexiscribe&artifact=scribe-find-1');
        await expect(page.locator('#plexiscribe-modal')).toBeVisible();
        const editor = page.locator('.plexiscribe-editor');
        await expect(editor).toContainText('Hello world');

        await page.locator('.plexiscribe-ribbon-tab[data-tab="home"]').click();
        await page.locator('button[data-action="find"]').click();
        const findBar = page.locator('#plexiscribe-modal-findbar');
        await expect(findBar).toBeVisible();

        const input = page.locator('#plexiscribe-modal-find-input');
        const count = page.locator('#plexiscribe-modal-find-count');
        await input.fill('Hello');
        // The input handler debounces highlighting by 80ms. Playwright's
        // auto-waiting expectation absorbs that without a fixed sleep.
        await expect(count).toHaveText('1 / 2');
        await expect(editor.locator('mark.plexiscribe-find-highlight')).toHaveCount(2);
        await expect(editor.locator('mark.plexiscribe-find-highlight.active')).toHaveCount(1);

        await page.locator('#plexiscribe-modal-find-next').click();
        await expect(count).toHaveText('2 / 2');
        await expect(editor.locator('mark.plexiscribe-find-highlight.active')).toHaveText('Hello');
    });
});
