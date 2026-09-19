// @ts-check
/**
 * PlexiSum on mobile viewports.
 *
 * The spreadsheet workspace must be usable on a phone-sized screen: the
 * workspace-mode layout floors the Univer host at a real height (the sheet
 * canvas collapses to a 56px strip if the host shrinks to its min-height in
 * an auto-height page), and the chrome above the sheet must stay reachable
 * even though the toolbar wraps onto multiple rows at 390px.
 */
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks, sumCanvasGeometry, formatSumCanvasGeometry, MIN_SUM_CANVAS_HEIGHT } = require('./helpers.cjs');

const REVENUE_WORKBOOK = {
    id: 'workbook-1',
    title: 'Revenue model',
    scope: 'personal',
    current_revision: 4,
    sheets: [{ id: 'sheet-1', name: 'Sheet 1', position: 0 }],
};

const MOCKED_API = {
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
};

test.describe('PlexiSum mobile workspace', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('renders a usable spreadsheet at 390x844', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, { api: MOCKED_API });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexisum&workbook=workbook-1');
        await expect(page.locator('.plexisuite-domain-workspace')).toContainText('Revenue model');

        // Univer engages (lazy chunk) and the sheet canvas attaches.
        await expect(page.locator('.plexisum-univer-host')).toBeVisible({ timeout: 45000 });
        await expect(page.locator('.plexisum-univer-host canvas').first()).toBeAttached({ timeout: 45000 });

        // Workspace mode is active: the shell is the fixed viewport-height
        // column, not the scrollable home page (that is what gives the host a
        // definite height instead of collapsing to its 320px min-height).
        await expect(page.locator('.plexisuite-shell')).toHaveClass(/plexisuite-workspace-mode/);

        // The sheet canvas has real height on mobile. The mobile media query
        // floors the host at 480px so the grid is actually usable: measured
        // healthy canvas is ~337px here, while a collapsed host (min-height
        // floor in an auto-height page) leaves a ~97px strip and the old
        // spacer-collapse bug left 56px. MIN_SUM_CANVAS_HEIGHT sits between
        // them with margin on both sides, so a partial collapse fails loudly.
        // The seeded viewport must have actually landed too (not just a tall
        // blank canvas): the store revision is surfaced in the workspace
        // header, and the canvas only exists once the viewport has seeded, so
        // both assertions converge inside the same retry window.
        await expect(async () => {
            const geometry = await sumCanvasGeometry(page);
            expect(geometry?.largest?.height, formatSumCanvasGeometry(geometry))
                .toBeGreaterThan(MIN_SUM_CANVAS_HEIGHT);
            await expect(page.locator('.plexisum-revision')).toHaveText('Rev 4');
        }).toPass({ timeout: 30000 });
    });
});
