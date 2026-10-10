// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks, mockPlexiApi, seedLocalStorage } = require('./helpers.cjs');

test.describe('Authentication pages', () => {
    test('login page renders the expected controls', async ({ page }) => {
        await seedLocalStorage(page, { 'plexichat_server_url': 'https://example.com' });
        await mockPlexiApi(page);
        await page.goto('/login');

        await expect(page.getByRole('heading', { name: /plexichat/i })).toBeVisible();
        await expect(page.locator('#server-address')).toHaveValue(/https?:\/\//);
        await expect(page.locator('#username')).toBeVisible();
        await expect(page.locator('#password')).toBeVisible();
        await expect(page.getByRole('button', { name: /sign in/i })).toBeVisible();
    });

    test('register page renders the expected controls', async ({ page }) => {
        await seedLocalStorage(page, { 'plexichat_server_url': 'https://example.com' });
        await mockPlexiApi(page);
        await page.goto('/register');

        await expect(page.locator('#server-address')).toHaveValue(/https?:\/\//);
        await expect(page.locator('#username')).toBeVisible();
        await expect(page.locator('#email')).toBeVisible();
        await expect(page.locator('#password')).toBeVisible();
        await expect(page.locator('#confirm-password')).toBeVisible();
        await expect(page.getByRole('button', { name: /create account/i })).toBeVisible();
    });

    test('saved theme preferences are applied on auth pages', async ({ page }) => {
        await seedLocalStorage(page, {
            'plexichat_server_url': 'https://example.com',
            'plexichat-theme': 'forest',
            'plexichat-accent': '#6366f1',
            'plexichat-layout-mode': 'mobile',
        });

        await mockPlexiApi(page);
        await page.goto('/login');
        await page.waitForLoadState('domcontentloaded');

        await expect(page.locator('html')).toHaveAttribute('data-theme', 'forest');
        await expect(page.locator('body')).toHaveClass(/theme-next/);

        const accent = await page.evaluate(() => ({
            stored: localStorage.getItem('plexichat-accent'),
            inline: document.documentElement.style.getPropertyValue('--accent').trim(),
        }));
        expect(accent).toEqual({ stored: '#6366f1', inline: '#6366f1' });
    });

    test('mocked authenticated users are redirected away from auth pages', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, { api: { servers: [], relationships: [] } });
        expect(session.status).toBe(200);

        await page.goto('/login');
        await expect(page).toHaveURL(/\/app(?:\.html)?(?:\/friends)?$/);
    });
});