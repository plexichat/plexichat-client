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
        // The header's chat button was removed; chat is reached through the
        // suite app switcher (its Plexichat entry closes the suite shell).
        await page.locator('#plexisuite-switcher-btn').click();
        await page.locator('.plexisuite-switcher-item').filter({ hasText: 'Plexichat' }).click();
        await expect(page.locator('#plexisuite-shell')).toHaveClass(/hidden/);
        await expect(page.locator('.main-content')).not.toHaveClass(/hidden/);
    });

    test('opens PlexiScribe revision history from the Review tab', async ({ page }) => {
        const artifact = {
            id: 'scribe-doc-1',
            artifact_type: 'plexiscribe',
            title: 'Launch plan',
            author_id: 'pw-user',
            payload: { document: '' },
        };
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                suiteArtifactsById: { 'scribe-doc-1': artifact },
                artifactOps: {
                    'scribe-doc-1': [
                        {
                            seq: 1,
                            op_type: 'replace_all',
                            actor_id: 'pw-user',
                            created_at: Date.now(),
                            op: { op_type: 'replace_all', fullContent: '{"version":1}', rev: 1 },
                        },
                    ],
                },
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexiscribe&artifact=scribe-doc-1');
        await expect(page.locator('.plexisuite-artifact-workspace')).toBeVisible();
        // The artifact workspace embeds the dedicated editor inline, so there
        // is no separate "Open in PlexiScribe" step to perform.
        await expect(page.locator('#plexiscribe-modal')).toBeVisible();
        await page.locator('.plexiscribe-ribbon-tab[data-tab="review"]').click();
        await page.locator('button[data-action="history"]').click();
        await expect(page.locator('.plexiscribe-history-panel')).toBeVisible();
        await expect(page.locator('.plexiscribe-history-panel')).toContainText('Revision history');
        await expect(page.locator('.plexiscribe-history-row')).toHaveCount(1);
        await expect(page.locator('.plexiscribe-history-row')).toContainText('replace_all');
    });

    test('PlexiScribe merges a remote OT edit without clobbering local text', async ({ page }) => {
        const artifact = {
            id: 'scribe-ot-1',
            artifact_type: 'plexiscribe',
            title: 'OT convergence',
            author_id: 'pw-user',
            payload: {
                document: JSON.stringify({
                    version: 1,
                    document: {
                        content_xml: '<?xml version="1.0" encoding="UTF-8"?><document><p>Hello</p></document>',
                    },
                }),
            },
        };
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                suiteArtifactsById: { 'scribe-ot-1': artifact },
                artifactItems: [artifact],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexiscribe&artifact=scribe-ot-1');
        await expect(page.locator('.plexisuite-artifact-workspace')).toBeVisible();
        // The artifact workspace embeds the dedicated editor inline, so there
        // is no separate "Open in PlexiScribe" step to perform.
        await expect(page.locator('#plexiscribe-modal')).toBeVisible();

        const editor = page.locator('.plexiscribe-editor');
        await expect(editor).toContainText('Hello');

        // Simulate another collaborator appending " world" to the first block
        // via the gateway-shaped handleRemoteOp entry point.
        await page.evaluate(() => {
            const blockEl = document.querySelector('.plexiscribe-editor [data-block-id]');
            const blockId = blockEl.getAttribute('data-block-id');
            window.PlexiscribeManager.handleRemoteOp(
                'scribe-ot-1',
                'other-user',
                {
                    op_type: 'text',
                    block_id: blockId,
                    ops: [5, ' world'],
                    client_id: 'other-user',
                    clock: 9,
                },
                2,
            );
        });

        await expect(editor).toContainText('Hello world');
    });

    test('PlexiScribe merges inline marks (set_marks) and splits around inserted text', async ({ page }) => {
        const artifact = {
            id: 'scribe-marks-1',
            artifact_type: 'plexiscribe',
            title: 'Mark convergence',
            author_id: 'pw-user',
            payload: {
                document: JSON.stringify({
                    version: 1,
                    document: {
                        content_xml: '<?xml version="1.0" encoding="UTF-8"?><document><p>Hello</p></document>',
                    },
                }),
            },
        };
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                suiteArtifactsById: { 'scribe-marks-1': artifact },
                artifactItems: [artifact],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexiscribe&artifact=scribe-marks-1');
        await expect(page.locator('.plexisuite-artifact-workspace')).toBeVisible();
        // The artifact workspace embeds the dedicated editor inline, so there
        // is no separate "Open in PlexiScribe" step to perform.
        await expect(page.locator('#plexiscribe-modal')).toBeVisible();

        const editor = page.locator('.plexiscribe-editor');
        await expect(editor).toContainText('Hello');

        // A collaborator bolds positions [1,4) -> "ell".
        await page.evaluate(() => {
            const blockEl = document.querySelector('.plexiscribe-editor [data-block-id]');
            const blockId = blockEl.getAttribute('data-block-id');
            window.PlexiscribeManager.handleRemoteOp(
                'scribe-marks-1',
                'other-user',
                { op_type: 'set_marks', block_id: blockId, start: 1, end: 4, key: 'bold', value: true, client_id: 'other-user', clock: 5 },
                2,
            );
        });
        await expect(editor.locator('b')).toHaveText('ell');

        // A concurrent text insert inside the bold range splits it: the
        // inserted "X" is not bold, and the surrounding letters stay bold.
        await page.evaluate(() => {
            const blockEl = document.querySelector('.plexiscribe-editor [data-block-id]');
            const blockId = blockEl.getAttribute('data-block-id');
            window.PlexiscribeManager.handleRemoteOp(
                'scribe-marks-1',
                'other-user',
                { op_type: 'text', block_id: blockId, ops: [2, 'X', 3], client_id: 'other-user', clock: 6 },
                3,
            );
        });
        await expect(editor).toContainText('HeXllo');
        const boldTexts = await editor.locator('b').allInnerTexts();
        expect(boldTexts.join('')).toBe('ell');
    });

    test('opens the PlexiBoard template library from the workspace editor', async ({ page }) => {
        const artifact = {
            id: 'board-1',
            artifact_type: 'whiteboard',
            title: 'Architecture sketch',
            author_id: 'pw-user',
            payload: { board: '{"version":2}' },
        };
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                suiteArtifactsById: { 'board-1': artifact },
                artifactItems: [artifact],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app.html#app=plexiboard&artifact=board-1');
        await expect(page.locator('.plexisuite-artifact-workspace')).toBeVisible();
        // The artifact workspace embeds the dedicated editor inline, so there
        // is no separate "Open in PlexiBoard" step to perform.
        await expect(page.locator('#whiteboard-modal')).toBeVisible();
        await page.locator('#whiteboard-modal-templates-btn').click();
        await expect(page.locator('.whiteboard-templates')).toBeVisible();
        // The template catalog in src/js/whiteboard/templates.js currently
        // exposes 17 element templates; pin the rendered count to it.
        await expect(page.locator('.whiteboard-template-btn')).toHaveCount(17);
    });
});
