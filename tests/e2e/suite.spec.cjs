// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

async function openSuiteHome(page) {
    await page.waitForFunction(() => (
        document.body.classList.contains('mobile-layout') || window.innerWidth > 1024
    ));
    const isMobile = await page.locator('body').evaluate((body) =>
        body.classList.contains('mobile-layout'),
    );
    if (isMobile) {
        await page.locator('#nav-suite').click();
    } else {
        await page.locator('#plexisuite-home-btn').click();
    }
    await expect(page).toHaveURL(/\/suite(?:#|$)/);
    // The URL changes at navigation commit, before suite.html's module entry
    // has wired the shell (picker, global-search forwarding). Wait for load so
    // the next interaction cannot race that wiring.
    await page.waitForLoadState('load');
    await expect(page.locator('#plexisuite-shell')).not.toHaveClass(/hidden/);
    await expect(page.locator('#suite-global-search')).toBeVisible();
}

test.describe('PlexiSuite domain homes', () => {
    test('opens the Stash home and renders server-backed items', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                stashItems: [
                    {
                        id: 'stash-1',
                        title: 'Project brief',
                        item_type: 'note',
                        scope: 'personal',
                        pinned: false,
                    },
                    {
                        id: 'stash-2',
                        title: 'Shared launch assets',
                        item_type: 'file',
                        scope: 'server',
                        pinned: true,
                    },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexistash');
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiStash');
        await expect(page.locator('.plexisuite-domain-card')).toHaveCount(2);
        await expect(page.locator('.plexisuite-domain-card').first()).toContainText('Project brief');
        await expect(page.locator('#plexisuite-search')).toHaveValue('');
    });

    test('filters the active Stash dataset without restoring the full list after loading', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                stashItems: [
                    { id: 'stash-1', title: 'Alpha notes', item_type: 'note', scope: 'personal' },
                    { id: 'stash-2', title: 'Beta contract', item_type: 'file', scope: 'personal' },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexistash');
        await expect(page.locator('.plexisuite-domain-card')).toHaveCount(2);
        await page.locator('#plexisuite-search').fill('beta');

        await expect(page.locator('.plexisuite-domain-card')).toHaveCount(1);
        await expect(page.locator('.plexisuite-domain-card')).toContainText('Beta contract');
    });

    test('creates a Stash item through the dedicated mutation endpoint', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [], stashItems: [] },
        });
        expect(session.status).toBe(200);

        const createRequest = page.waitForRequest(request => (
            request.url().includes('/api/v1/suite/stash/items') && request.method() === 'POST'
        ));
        await page.goto('/app.html#app=plexistash');
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiStash');
        await expect(page.locator('.plexisuite-empty-state')).toBeVisible();
        // The header action opens the creator dialog; note is the default type.
        await page.locator('#plexisuite-create-btn').click();
        const dialog = page.locator('.plexistash-creator');
        await expect(dialog).toBeVisible();
        await dialog.locator('[data-field="title"]').fill('Untitled note');
        await dialog.locator('[data-choice="create"]').click();
        const request = await createRequest;
        expect(request.postDataJSON()).toMatchObject({
            item_type: 'note',
            scope: 'personal',
        });
        await expect(page.locator('.plexisuite-domain-workspace')).toContainText('Untitled note');
    });

    test('opens a Stash workspace from a domain card with keyboard activation', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                stashItems: [
                    { id: 'stash-keyboard', title: 'Keyboard brief', item_type: 'note', scope: 'personal' },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexistash');
        const card = page.locator('.plexistash-file-card').first();
        const openButton = card.locator('.plexistash-file-main');
        await expect(openButton).toBeVisible();
        await expect(card).not.toHaveAttribute('role', 'button');
        await openButton.focus();
        await openButton.press('Enter');

        const viewer = page.locator('.plexistash-viewer');
        await expect(viewer).toBeVisible();
        await expect(viewer).toContainText('Keyboard brief');
        await viewer.getByRole('button', { name: 'Details' }).click();
        await expect(page.locator('.plexistash-workspace')).toContainText('Keyboard brief');
        await expect(page).toHaveURL(/#app=plexistash&item=stash-keyboard$/);
    });

    test('shows a retryable error when a Stash detail response is empty', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                stashItems: [
                    { id: 'stash-empty', title: 'Missing detail', item_type: 'note', scope: 'personal' },
                ],
                emptyStashDetails: ['stash-empty'],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexistash&item=stash-empty');
        await expect(page.locator('.plexisuite-inline-error')).toContainText('Workspace unavailable');
        await expect(page.locator('.plexisuite-inline-error button')).toHaveText('Retry');
        await expect(page.locator('.plexisuite-recent-grid')).toHaveAttribute('aria-busy', 'false');
    });

    test('opens the Sum home, filters workbooks, and preserves app state through history', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                sumWorkbooks: [
                    { id: 'workbook-1', title: 'Revenue model', scope: 'personal', current_revision: 4 },
                    { id: 'workbook-2', title: 'Hiring plan', scope: 'personal', current_revision: 2 },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexisum');
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiSum');
        await expect(page.locator('.plexisuite-domain-card')).toHaveCount(2);
        await page.locator('#plexisuite-search').fill('revenue');
        await expect(page.locator('.plexisuite-domain-card')).toHaveCount(1);
        await expect(page.locator('.plexisuite-domain-card')).toContainText('Revenue model');

        // The back-chat button was removed; the exit affordance is the app
        // switcher (launcher.js openAppHome('plexichat') -> closeSuiteShell).
        await page.locator('#plexisuite-switcher-btn').click();
        await page.locator('.plexisuite-switcher-item', { hasText: 'Plexichat' }).click();
        await expect(page.locator('#plexisuite-shell')).toHaveClass(/hidden/);
        await page.goBack();
        await expect(page).toHaveURL(/#app=plexisum$/);
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiSum');
    });

    test('opens the Scribe home with server-backed documents and templates', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                artifactItems: [
                    {
                        id: 'scribe-doc-1',
                        artifact_type: 'plexiscribe',
                        title: 'Launch plan',
                        summary: 'Product launch planning',
                        status: 'completed',
                        scope: { conversationId: null, channelId: null, serverId: null },
                        updatedAt: Date.now(),
                    },
                    {
                        id: 'scribe-doc-2',
                        artifact_type: 'plexiscribe',
                        title: 'Retro notes',
                        summary: null,
                        status: 'draft',
                        scope: { conversationId: null, channelId: null, serverId: 'server-1' },
                        updatedAt: Date.now(),
                    },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexiscribe');
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiScribe');
        await expect(page.locator('.plexisuite-template-card')).toHaveCount(3);
        await expect(page.locator('.plexisuite-artifact-card')).toHaveCount(2);
        await expect(page.locator('.plexisuite-artifact-card').first()).toContainText('Launch plan');
        await expect(page.locator('.plexisuite-artifact-card').last()).toContainText('shared');
        await expect(page.locator('.plexisuite-status-badge.is-success')).toHaveCount(1);
        await expect(page.locator('.plexisuite-status-badge.is-warning')).toHaveCount(1);
        await expect(page.locator('#plexisuite-recent-title')).toHaveText('Documents');
    });

    test('filters the Scribe dataset and hides templates while searching', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                artifactItems: [
                    { id: 'scribe-a', artifact_type: 'plexiscribe', title: 'Alpha notes', status: 'completed', scope: {} },
                    { id: 'scribe-b', artifact_type: 'plexiscribe', title: 'Beta plan', status: 'draft', scope: {} },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexiscribe');
        await expect(page.locator('.plexisuite-artifact-card')).toHaveCount(2);
        await page.locator('#plexisuite-search').fill('beta');

        await expect(page.locator('.plexisuite-artifact-card')).toHaveCount(1);
        await expect(page.locator('.plexisuite-artifact-card')).toContainText('Beta plan');
        await expect(page.locator('.plexisuite-template-card')).toHaveCount(0);
    });

    test('creates a document from a Scribe template through the artifact endpoint', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [], artifactItems: [] },
        });
        expect(session.status).toBe(200);

        const createRequest = page.waitForRequest(request => (
            request.url().includes('/api/v1/artifacts') && request.method() === 'POST'
        ));
        await page.goto('/app.html#app=plexiscribe');
        await expect(page.locator('.plexisuite-template-card')).toHaveCount(3);
        await page.locator('.plexisuite-template-card').first().click();

        const request = await createRequest;
        const body = request.postDataJSON();
        expect(body.artifact_type).toBe('plexiscribe');
        expect(body.title).toBe('Meeting notes');
        // payload.document is a serialized JSON string whose parsed value has
        // document.content_html (see scribeTemplatePayload in launcher.js and
        // the editor's own createPlexiscribe flow).
        const document = JSON.parse(body.payload.document);
        expect(document.document.content_html).toContain('Meeting notes');
    });

    test('searches server-backed universal metadata across app types', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                suiteRecentItems: [
                    {
                        id: 'scribe-search-1',
                        appId: 'plexiscribe',
                        artifactType: 'plexiscribe',
                        title: 'Launch notes',
                        summary: 'Product launch planning',
                    },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app');
        await openSuiteHome(page);
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiSuite');
        await page.locator('#suite-global-search').fill('launch notes');

        await expect(page.locator('#plexisuite-recent-title')).toHaveText('Search results');
        await expect(page.locator('.plexisuite-recent-card')).toHaveCount(1);
        await expect(page.locator('.plexisuite-recent-card')).toContainText('Launch notes');
        await expect(page.locator('#plexisuite-recent-status')).toContainText('1 result');
    });

    test('clears universal search and restores the recent-work view', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                suiteRecentItems: [
                    {
                        id: 'recent-1',
                        appId: 'plexiscribe',
                        artifactType: 'plexiscribe',
                        title: 'Recent document',
                        summary: 'Document',
                    },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app');
        await openSuiteHome(page);
        const appCards = page.locator('.plexisuite-app-card');
        await expect(appCards).toHaveCount(6);
        await page.locator('#suite-global-search').fill('not present');
        await expect(page.locator('#plexisuite-recent-title')).toHaveText('Search results');
        await page.locator('#suite-global-search').fill('');

        await expect(appCards).toHaveCount(6);
        await expect(page.locator('.plexisuite-app-card:visible')).toHaveCount(6);
        await expect(page.locator('#plexisuite-recent-title')).toHaveText('Recent work');
        await expect(page.locator('.plexisuite-recent-card')).toContainText('Recent document');
    });

    test('preserves browser history across the universal home, app home, and Plexichat core', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [] },
        });
        expect(session.status).toBe(200);

        await page.goto('/app');
        await openSuiteHome(page);
        await expect(page).toHaveURL(/#suite=home$/);
        await page.getByRole('button', { name: 'Open PlexiStash' }).click();
        await expect(page).toHaveURL(/#app=plexistash$/);
        // Exit via the standalone app picker (the in-shell header is hidden).
        await page.locator('#plexisuite-home-btn').click();
        await page.locator('.suite-app-picker-app[data-app-id="plexichat"]').click();
        await expect(page).toHaveURL(/\/app(?:\\.html)?$/);
        await expect(page.locator('.main-content')).toBeVisible();

        await page.goBack();
        await expect(page).toHaveURL(/#app=plexistash$/);
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiStash');
        await page.goBack();
        await expect(page).toHaveURL(/#suite=home$/);
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiSuite');
    });

    test('switches from the universal home with the accessible app switcher', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [] },
        });
        expect(session.status).toBe(200);

        await page.goto('/app');
        await openSuiteHome(page);
        await page.locator('#plexisuite-home-btn').click();
        const picker = page.locator('#suite-app-picker');
        await expect(picker).toBeVisible();
        await expect(page.locator('#plexisuite-home-btn')).toHaveAttribute('aria-expanded', 'true');
        await picker.locator('.suite-app-picker-app[data-app-id="plexistash"]').click();
        await expect(page).toHaveURL(/#app=plexistash$/);
        await expect(page.locator('#plexisuite-title')).toHaveText('PlexiStash');
    });
});
