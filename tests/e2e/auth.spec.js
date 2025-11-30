// @ts-check
const { test, expect } = require('@playwright/test');

/**
 * Authentication Tests
 * Tests login, registration, logout, and 2FA flows
 */

test.describe('Authentication', () => {
    test.beforeEach(async ({ page }) => {
        // Clear any existing session
        await page.context().clearCookies();
    });

    test('should display login page', async ({ page }) => {
        await page.goto('/login');
        
        await expect(page.locator('h1')).toContainText('PlexiChat');
        await expect(page.locator('input[name="username"], #username')).toBeVisible();
        await expect(page.locator('input[name="password"], #password')).toBeVisible();
        await expect(page.locator('button[type="submit"]')).toBeVisible();
    });

    test('should show error for invalid credentials', async ({ page }) => {
        await page.goto('/login');
        
        await page.fill('input[name="username"], #username', 'invaliduser');
        await page.fill('input[name="password"], #password', 'wrongpassword');
        await page.click('button[type="submit"]');
        
        // Should show error message
        await expect(page.locator('.error-message, .error, [class*="error"]')).toBeVisible({ timeout: 10000 });
    });

    test('should navigate to register page', async ({ page }) => {
        await page.goto('/login');
        
        await page.click('a[href="/register"], text=Register, text=Sign up');
        
        await expect(page).toHaveURL(/register/);
        await expect(page.locator('input[name="email"], #email')).toBeVisible();
    });

    test('should display registration form', async ({ page }) => {
        await page.goto('/register');
        
        await expect(page.locator('input[name="username"], #username')).toBeVisible();
        await expect(page.locator('input[name="email"], #email')).toBeVisible();
        await expect(page.locator('input[name="password"], #password')).toBeVisible();
    });

    test('should validate registration form', async ({ page }) => {
        await page.goto('/register');
        
        // Try to submit empty form
        await page.click('button[type="submit"]');
        
        // HTML5 validation should prevent submission
        const usernameInput = page.locator('input[name="username"], #username');
        await expect(usernameInput).toHaveAttribute('required', '');
    });

    test('should show password requirements', async ({ page }) => {
        await page.goto('/register');
        
        await page.fill('input[name="username"], #username', 'testuser');
        await page.fill('input[name="email"], #email', 'test@example.com');
        await page.fill('input[name="password"], #password', 'weak');
        await page.click('button[type="submit"]');
        
        // Should show password error (too short)
        await expect(page.locator('.error-message, .error, [class*="error"]')).toBeVisible({ timeout: 10000 });
    });
});

test.describe('Session Management', () => {
    test('should redirect to login when not authenticated', async ({ page }) => {
        await page.goto('/app');
        
        // Should redirect to login
        await expect(page).toHaveURL(/login/, { timeout: 10000 });
    });

    test('should redirect to login when accessing settings without auth', async ({ page }) => {
        await page.goto('/settings');
        
        await expect(page).toHaveURL(/login/, { timeout: 10000 });
    });
});
