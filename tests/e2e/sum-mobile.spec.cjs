// @ts-check
/**
 * PlexiSum on phone-sized and narrow viewports.
 *
 * The spreadsheet workspace must stay usable on every screen it claims to
 * support: the workspace-mode layout floors the Univer host at a real height
 * (the sheet canvas collapses to a ~27px strip if the host shrinks away), and
 * the chrome above the sheet must stay reachable even though the toolbar wraps
 * onto several rows at narrow widths.
 *
 * The floors are a deliberate step at the 760px breakpoint, not a smooth
 * curve, so this spec asserts the floor itself at each width rather than only
 * that "the canvas looks tall enough":
 *
 *   width <= 760px  ->  launcher.css floors .plexisum-univer-host at 480px
 *   width  > 760px  ->  plexisum.css / plexisum-univer.css floor it at 320px
 *
 * Measured steady-state canvas heights: 337px (narrow branch) and 177px (wide
 * branch). MIN_SUM_CANVAS_HEIGHT (150) sits between the healthy readings and
 * every collapse mode, so a partial collapse still fails loudly.
 *
 * The Canvas geometry helper reports the floors on BOTH hosts
 * (.plexisum-grid-host and .plexisum-univer-host) because the two historical
 * failures landed on different elements.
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

/** The floor launcher.css applies under the 760px media query. */
const NARROW_FLOOR = '480px';
/** The floor plexisum.css / plexisum-univer.css apply everywhere. */
const WIDE_FLOOR = '320px';

/**
 * Every width class the workspace has to survive, plus the exact breakpoint
 * boundary (760 is narrow, 761 is wide) so an off-by-one in the media query
 * cannot slip through.
 */
const VIEWPORTS = [
    { name: '320x568 smallest supported portrait', width: 320, height: 568, floor: NARROW_FLOOR },
    { name: '360x640 android portrait', width: 360, height: 640, floor: NARROW_FLOOR },
    { name: '390x844 iphone 12 portrait', width: 390, height: 844, floor: NARROW_FLOOR },
    { name: '480x800 large phone portrait', width: 480, height: 800, floor: NARROW_FLOOR },
    { name: '600x900 phablet portrait', width: 600, height: 900, floor: NARROW_FLOOR },
    { name: '740x360 short landscape', width: 740, height: 360, floor: NARROW_FLOOR },
    { name: '760x1024 last narrow width', width: 760, height: 1024, floor: NARROW_FLOOR },
    { name: '761x1024 first wide width', width: 761, height: 1024, floor: WIDE_FLOOR },
];

test.describe('PlexiSum mobile workspace', () => {
    for (const viewport of VIEWPORTS) {
        test.describe(viewport.name, () => {
            test.use({ viewport: { width: viewport.width, height: viewport.height } });

            test('renders a usable spreadsheet', async ({ page }) => {
                const { session } = await authenticateWithMocks(page, { api: MOCKED_API });
                expect(session.status).toBe(200);

                await page.goto('/app.html#app=plexisum&workbook=workbook-1');
                // App boot, not a settled assertion: the workspace shell only
                // exists once the app has mounted and routed to the workbook, so
                // this waits on the default 5s expect window while the Univer
                // waits right below it already allow 45s. Under load the shell
                // arrived after 5s and this line redded the test before any of
                // its own budgets were consulted.
                await expect(page.locator('.plexisuite-domain-workspace')).toContainText('Revenue model', { timeout: 45000 });

                // Univer engages (lazy chunk) and the sheet canvas attaches.
                await expect(page.locator('.plexisum-univer-host')).toBeVisible({ timeout: 45000 });
                await expect(page.locator('.plexisum-univer-host canvas').first()).toBeAttached({ timeout: 45000 });

                // Workspace mode is active: the shell is the fixed viewport-height
                // column, not the scrollable home page (that is what gives the host
                // a definite height instead of collapsing to its floor).
                await expect(page.locator('.plexisuite-shell')).toHaveClass(/plexisuite-workspace-mode/);

                // The seeded viewport must have actually landed too (not just a tall
                // blank canvas): the store revision is surfaced in the workspace
                // header, and the canvas only exists once the viewport has seeded,
                // so both assertions converge inside the same retry window.
                await expect(async () => {
                    const geometry = await sumCanvasGeometry(page);
                    // The floors for this width class are intact. Asserting the
                    // computed value (not just a non-zero one) is what catches a
                    // later stylesheet zeroing or lowering them: the e2e canvas
                    // assertion alone would still pass at 480px on a wide screen.
                    //
                    // Both hosts are checked because they are where the two
                    // historical failures landed -- the inner Univer host floor
                    // cannot detect a clobber of the outer grid host, which is
                    // what suite-workspace-fixes.css actually reset to zero.
                    const label = `${viewport.name}: ${formatSumCanvasGeometry(geometry)}`;
                    expect(geometry?.hostMinHeight, `univer host floor for ${label}`).toBe(viewport.floor);
                    expect(geometry?.gridHostMinHeight, `grid host floor for ${label}`).toBe(viewport.floor);
                    expect(geometry?.largest?.height, formatSumCanvasGeometry(geometry))
                        .toBeGreaterThan(MIN_SUM_CANVAS_HEIGHT);
                    await expect(page.locator('.plexisum-revision')).toHaveText('Rev 4');
                }).toPass({ timeout: 30000 });
            });
        });
    }
});
