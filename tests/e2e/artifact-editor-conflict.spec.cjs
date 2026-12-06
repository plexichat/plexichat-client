// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

const BASE_ARTIFACT = {
    id: 'artifact-1',
    artifact_type: 'plexiscript',
    title: 'conflict.js',
    author_id: 'pw-user',
    rev: 1,
    payload: {
        content: 'let local = 1;',
        language: 'javascript',
        filename: 'conflict.js',
    },
};

// A newer persisted revision with different content: the re-fetch after the
// 409 makes the editor take the last-write-wins conflict path.
const REMOTE_ARTIFACT = {
    ...BASE_ARTIFACT,
    rev: 2,
    payload: {
        content: 'let server = 2;',
        language: 'javascript',
        filename: 'conflict.js',
    },
};

test.describe('Artifact editor conflict recovery', () => {
    test('conflict copy reports a blocked clipboard instead of a false success', async ({ page }) => {
        // Force every clipboard path to fail: the async API rejects and the
        // legacy execCommand fallback reports failure.
        await page.addInitScript(() => {
            Object.defineProperty(navigator, 'clipboard', {
                configurable: true,
                value: { writeText: () => Promise.reject(new Error('blocked in test')) },
            });
            Document.prototype.execCommand = () => false;
        });

        const { session } = await authenticateWithMocks(page, {
            api: { suiteArtifactsById: { 'artifact-1': BASE_ARTIFACT } },
        });
        expect(session.status).toBe(200);

        // PATCH trips the rev guard (409); the re-fetch returns the newer rev.
        await page.route('**/api/v1/artifacts/artifact-1', async route => {
            const method = route.request().method();
            if (method === 'PATCH') {
                return route.fulfill({
                    status: 409,
                    contentType: 'application/json',
                    body: JSON.stringify({ error: { code: 409, message: 'revision conflict' } }),
                });
            }
            if (method === 'GET') {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify(REMOTE_ARTIFACT),
                });
            }
            return route.fallback();
        });

        await page.evaluate(artifact => window.openArtifactEditor(artifact), BASE_ARTIFACT);

        const modal = page.locator('#artifact-editor-modal');
        await expect(modal).toBeVisible();

        // Edit, then save: the write is rejected as stale and the editor
        // re-bases onto the newer revision, showing the conflict bar.
        await modal.locator('.cm-content').click();
        await page.keyboard.type(' // local edit');
        await modal.locator('#artifact-editor-modal-save').click();

        const conflictBar = modal.locator('#artifact-editor-modal-conflict');
        await expect(conflictBar).not.toHaveClass(/hidden/);

        await modal.locator('#artifact-editor-modal-conflict-copy').click();

        await expect(
            page.locator('.toast.error', {
                hasText: 'Could not copy - select the text manually before closing.',
            }),
        ).toBeVisible();
        // The version is still recoverable: the bar stays while the copy failed.
        await expect(conflictBar).not.toHaveClass(/hidden/);
    });
});
