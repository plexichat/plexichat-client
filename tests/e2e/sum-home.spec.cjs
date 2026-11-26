// @ts-check
/**
 * PlexiSum home surface in the suite shell: the server-driven workbook list
 * with pin/unpin (pinned workbooks float to the top), the template gallery
 * (instantiate your own copy from a server template), and the large-workbook
 * indexing / calculation status badges. All API responses are mocked through
 * the shared helpers.
 */
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

const ALPHA = {
    id: 'wb-alpha',
    title: 'Alpha model',
    scope: 'personal',
    current_revision: 3,
    updated_at: 1000,
    sheets: [{ id: 'sheet-alpha', name: 'Sheet 1', position: 0 }],
};

const BETA = {
    id: 'wb-beta',
    title: 'Beta model',
    scope: 'personal',
    current_revision: 7,
    updated_at: 3000,
    sheets: [{ id: 'sheet-beta', name: 'Sheet 1', position: 0 }],
};

const BUDGET_TEMPLATE = {
    id: 'tmpl-budget',
    title: 'Budget planner',
    scope: 'personal',
    current_revision: 1,
    sheets: [{ id: 'sheet-template', name: 'Sheet 1', position: 0 }],
};

test.describe('PlexiSum home', () => {
    test('pin button floats the workbook to the top of the Sum home', async ({ page }) => {
        await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                sumWorkbooks: [ALPHA, BETA],
            },
        });

        await page.goto('/app.html#app=plexisum');

        const cards = page.locator('.plexisuite-recent-card[data-item-id]');
        await expect(cards).toHaveCount(2);
        // Server ordering: most recently updated first (BETA).
        await expect(cards.nth(0)).toContainText('Beta model');
        await expect(cards.nth(1)).toContainText('Alpha model');

        // Pin ALPHA from its home card.
        const alphaCard = page.locator('.plexisuite-recent-card', { hasText: 'Alpha model' });
        await alphaCard.locator('.plexisuite-card-action').click();

        // The home reloads and the pinned workbook floats to the top.
        await expect(cards.nth(0)).toContainText('Alpha model');
        await expect(cards.nth(1)).toContainText('Beta model');
        // The card action reflects the new state.
        await expect(alphaCard.locator('.plexisuite-card-action')).toHaveAttribute('aria-label', 'Unpin workbook');

        // Unpin again: order falls back to recency.
        await alphaCard.locator('.plexisuite-card-action').click();
        await expect(cards.nth(0)).toContainText('Beta model');
        await expect(cards.nth(1)).toContainText('Alpha model');
        await expect(alphaCard.locator('.plexisuite-card-action')).toHaveAttribute('aria-label', 'Pin workbook');
    });

    test('template gallery renders server templates and instantiates a copy', async ({ page }) => {
        await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                sumWorkbooks: [ALPHA],
                sumTemplates: [BUDGET_TEMPLATE],
            },
        });

        await page.goto('/app.html#app=plexisum');

        // The template row renders with the server-flagged template.
        const templates = page.locator('.plexisuite-sum-templates');
        await expect(templates).toBeVisible();
        await expect(templates).toContainText('Start from a template');
        const templateCard = page.locator('.plexisuite-template-card', { hasText: 'Budget planner' });
        await expect(templateCard).toBeVisible();

        // The instantiate flow prompts for a name, then opens the copy. The
        // from-template request must carry the right template id + title.
        const fromTemplateRequest = page.waitForRequest((request) => (
            request.url().includes('/suite/sum/workbooks/from-template')
            && request.method() === 'POST'
        ));
        page.once('dialog', (dialog) => dialog.accept('My budget'));
        await templateCard.click();

        const created = await fromTemplateRequest;
        expect(created.postDataJSON()).toMatchObject({ template_id: 'tmpl-budget', title: 'My budget' });
        // The copy opens in the workbook workspace (id is mock-generated).
        await expect(page).toHaveURL(/#app=plexisum&workbook=workbook-\d+/, { timeout: 15000 });
        await expect(page.locator('.plexisuite-domain-workspace')).toContainText('My budget', { timeout: 15000 });
    });

    test('status badges surface indexing and calculation state', async ({ page }) => {
        await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                sumWorkbooks: [{
                    ...BETA,
                    index_state: 'indexing',
                    calculation_state: 'calculated',
                }],
            },
        });

        await page.goto('/app.html#app=plexisum');

        const meta = page.locator('.plexisuite-sum-meta');
        await expect(meta).toBeVisible();
        await expect(meta.locator('.plexisuite-status-badge.is-indexing')).toHaveText('Indexing');
        await expect(meta.locator('.plexisuite-status-badge.is-calculated')).toHaveText('Formulas');
    });

    test('pinned workbooks open directly from the home card', async ({ page }) => {
        await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                sumWorkbooks: [{ ...BETA, pinned: true }],
            },
        });

        await page.goto('/app.html#app=plexisum');
        const card = page.locator('.plexisuite-recent-card[data-item-id="wb-beta"]');
        await expect(card).toContainText('Beta model');
        await card.locator('.plexisuite-card-main').click();

        await expect(page).toHaveURL(/#app=plexisum&workbook=wb-beta/, { timeout: 15000 });
        await expect(page.locator('.plexisuite-domain-workspace')).toContainText('Beta model');
    });
});
