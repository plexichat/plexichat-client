// @ts-check
const { test, expect } = require('@playwright/test');

/**
 * Navigation Tests
 * Tests routing, deep linking, and navigation flows
 */

test.describe('Navigation', () => {
    test.beforeEach(async ({ page }) => {
        await page.context().clearCookies();
    });

    test('root redirects to login when not authenticated', async ({ page }) => {
        await page.goto('/');
        await expect(page).toHaveURL(/login/, { timeout: 10000 });
    });

    test('app route redirects to login when not authenticated', async ({ page }) => {
        await page.goto('/app');
        await expect(page).toHaveURL(/login/, { timeout: 10000 });
    });

    test('deep link server route redirects to login', async ({ page }) => {
        await page.goto('/app/servers/123');
        await expect(page).toHaveURL(/login/, { timeout: 10000 });
    });

    test('deep link channel route redirects to login', async ({ page }) => {
        await page.goto('/app/servers/123/channels/456');
        await expect(page).toHaveURL(/login/, { timeout: 10000 });
    });

    test('deep link DMs route redirects to login', async ({ page }) => {
        await page.goto('/app/dms');
        await expect(page).toHaveURL(/login/, { timeout: 10000 });
    });

    test('deep link friends route redirects to login', async ({ page }) => {
        await page.goto('/app/friends');
        await expect(page).toHaveURL(/login/, { timeout: 10000 });
    });

    test('login page has link to register', async ({ page }) => {
        await page.goto('/login');
        
        const registerLink = page.locator('a[href="/register"], a:has-text("Sign up"), a:has-text("Register")');
        await expect(registerLink).toBeVisible();
    });

    test('register page has link to login', async ({ page }) => {
        await page.goto('/register');
        
        const loginLink = page.locator('a[href="/login"], a:has-text("Sign in"), a:has-text("Login")');
        await expect(loginLink).toBeVisible();
    });
});

test.describe('Page Titles', () => {
    test('login page has correct title', async ({ page }) => {
        await page.goto('/login');
        await expect(page).toHaveTitle(/Login|PlexiChat/);
    });

    test('register page has correct title', async ({ page }) => {
        await page.goto('/register');
        await expect(page).toHaveTitle(/Register|PlexiChat/);
    });
});
