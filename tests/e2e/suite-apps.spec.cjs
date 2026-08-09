// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

test.describe('PlexiSuite apps', () => {
    test('opens the PlexiBoard home and lists whiteboard artifacts', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                artifactItems: [
                    {
                        id: 'board-1',
                        artifact_type: 'whiteboard',
                        title: 'Architecture sketch',
                        summary: 'System design',
                        status: 'completed',
                        scope: { conversationId: null, channelId: null, serverId: null },
                        updatedAt: Date.now(),
                    },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexiboard');
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiBoard');
        await expect(page.locator('.plexisuite-artifact-card')).toContainText('Architecture sketch');
    });

    test('opens the PlexiScript home and renders script artifacts', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                artifactItems: [
                    {
                        id: 'script-1',
                        artifact_type: 'plexiscript',
                        title: 'Deploy script',
                        summary: 'Automation',
                        status: 'draft',
                        scope: { conversationId: null, channelId: null, serverId: null },
                        updatedAt: Date.now(),
                    },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexiscript');
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiScript');
        await expect(page.locator('.plexisuite-artifact-card')).toContainText('Deploy script');
    });

    test('opens the Sum workspace for an existing workbook', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                sumWorkbooks: [
                    {
                        id: 'workbook-1',
                        title: 'Revenue model',
                        scope: 'personal',
                        current_revision: 4,
                        sheets: [{ id: 'sheet-1', name: 'Sheet 1', position: 0 }],
                    },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexisum&workbook=workbook-1');
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiSum');
        await expect(page.locator('.plexisuite-domain-workspace')).toContainText('Revenue model');
    });

    test('switches between apps using the accessible switcher menu', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [] },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#suite=home');
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiSuite');
        await page.locator('#plexisuite-switcher-btn').click();
        await expect(page.locator('#plexisuite-switcher')).toBeVisible();
        await page.getByRole('menuitem', { name: 'PlexiSum' }).click();
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiSum');
        await expect(page).toHaveURL(/#app=plexisum$/);
    });

    test('suite home shows the app catalog with all six apps', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [] },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#suite=home');
        await expect(page.locator('#plexisuite-app-grid .plexisuite-app-card')).toHaveCount(6);
        for (const label of ['Plexichat', 'PlexiScribe', 'PlexiScript', 'PlexiBoard', 'PlexiStash', 'PlexiSum']) {
            await expect(page.locator('.plexisuite-app-card', { hasText: label })).toBeVisible();
        }
    });

    test('returns to chat from a suite app and preserves the main content', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [] },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexisum');
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiSum');
        await page.locator('#plexisuite-back-chat').click();
        await expect(page.locator('#plexisuite-shell')).toHaveClass(/hidden/);
        await expect(page.locator('.main-content')).not.toHaveClass(/hidden/);
    });
});
