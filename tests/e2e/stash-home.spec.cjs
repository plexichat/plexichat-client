// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

test.describe('PlexiStash home', () => {
    test('renders stash items and toggles between grid and list views', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                stashItems: [
                    {
                        id: 'stash-1',
                        owner_id: 'pw-user',
                        item_type: 'note',
                        title: 'Meeting notes',
                        description: 'Action items from today',
                        scope: 'personal',
                        server_id: null,
                        pinned: false,
                        media_object_id: null,
                        current_version_id: null,
                        metadata: {},
                        tags: [],
                    },
                    {
                        id: 'stash-2',
                        owner_id: 'pw-user',
                        item_type: 'file',
                        title: 'Design mock',
                        description: 'Latest UI mockup',
                        scope: 'personal',
                        server_id: null,
                        pinned: false,
                        media_object_id: '99',
                        current_version_id: null,
                        metadata: { content_type: 'image/png' },
                        tags: [],
                    },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexistash');
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiStash');
        await expect(page.locator('.plexisuite-domain-card')).toHaveCount(2);
        await expect(page.locator('.plexisuite-domain-card', { hasText: 'Meeting notes' })).toBeVisible();

        // The view toggle starts in grid mode.
        const toggleButtons = page.locator('.plexistash-view-toggle-btn');
        await expect(toggleButtons).toHaveCount(2);
        await expect(toggleButtons.first()).toHaveAttribute('aria-label', 'Grid view');
        await expect(toggleButtons.first()).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('.plexisuite-stash-home')).not.toHaveClass(/is-list/);

        // Switch to list view: the layout class flips and the button state moves.
        await toggleButtons.nth(1).click();
        await expect(page.locator('.plexisuite-stash-home')).toHaveClass(/is-list/);
        await expect(toggleButtons.nth(1)).toHaveAttribute('aria-pressed', 'true');
        await expect(toggleButtons.first()).toHaveAttribute('aria-pressed', 'false');

        // The preference persists across a re-render/visit (localStorage).
        const persisted = await page.evaluate(() => localStorage.getItem('plexisuite.stash.viewMode'));
        expect(persisted).toBe('list');

        // Switch back to grid.
        await toggleButtons.first().click();
        await expect(page.locator('.plexisuite-stash-home')).not.toHaveClass(/is-list/);
        await expect(toggleButtons.first()).toHaveAttribute('aria-pressed', 'true');
    });

    test('card thumbnails render for image items without breaking the toggle', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                stashItems: [
                    {
                        id: 'stash-img',
                        owner_id: 'pw-user',
                        item_type: 'file',
                        title: 'Screenshot',
                        description: '',
                        scope: 'personal',
                        server_id: null,
                        pinned: false,
                        media_object_id: '42',
                        current_version_id: null,
                        metadata: { content_type: 'image/png' },
                        tags: [],
                    },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexistash');
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiStash');
        await expect(page.locator('.plexisuite-card-thumb')).toHaveCount(1);

        // Toggling still works with a thumbnail present.
        await page.getByRole('button', { name: 'List view' }).click();
        await expect(page.locator('.plexisuite-stash-home')).toHaveClass(/is-list/);
    });
});
