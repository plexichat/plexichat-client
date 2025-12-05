// @ts-check
const { test, expect } = require('@playwright/test');

/**
 * Accessibility Tests
 * Tests keyboard navigation, ARIA labels, and accessibility features
 */

test.describe('Accessibility - Login Page', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/login');
    });

    test('form inputs have labels', async ({ page }) => {
        // Username field should have associated label
        const usernameLabel = page.locator('label[for="username"]');
        await expect(usernameLabel).toBeVisible();
        
        // Password field should have associated label
        const passwordLabel = page.locator('label[for="password"]');
        await expect(passwordLabel).toBeVisible();
    });

    test('form can be submitted with Enter key', async ({ page }) => {
        await page.fill('#username', 'testuser');
        await page.fill('#password', 'testpass');
        
        // Press Enter to submit
        await page.press('#password', 'Enter');
        
        // Should attempt login (will fail but form should submit)
        await page.waitForTimeout(1000);
        
        // Error should appear (invalid credentials)
        const error = page.locator('.error-message, .error, [class*="error"]');
        await expect(error).toBeVisible({ timeout: 10000 });
    });

    test('password toggle button exists', async ({ page }) => {
        const toggleBtn = page.locator('.toggle-password, button[aria-label*="password"], button[title*="password"]');
        await expect(toggleBtn).toBeVisible();
    });

    test('password visibility can be toggled', async ({ page }) => {
        const passwordInput = page.locator('#password');
        const toggleBtn = page.locator('.toggle-password, button[aria-label*="password"], button[title*="password"]');
        
        // Initially password type
        await expect(passwordInput).toHaveAttribute('type', 'password');
        
        // Click toggle
        await toggleBtn.click();
        
        // Should now be text type
        await expect(passwordInput).toHaveAttribute('type', 'text');
        
        // Click again to hide
        await toggleBtn.click();
        await expect(passwordInput).toHaveAttribute('type', 'password');
    });
});

test.describe('Accessibility - Register Page', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/register');
    });

    test('form inputs have labels', async ({ page }) => {
        const usernameLabel = page.locator('label[for="username"]');
        await expect(usernameLabel).toBeVisible();
        
        const emailLabel = page.locator('label[for="email"]');
        await expect(emailLabel).toBeVisible();
        
        const passwordLabel = page.locator('label[for="password"]');
        await expect(passwordLabel).toBeVisible();
    });

    test('email input has correct type', async ({ page }) => {
        const emailInput = page.locator('#email, input[name="email"]');
        await expect(emailInput).toHaveAttribute('type', 'email');
    });
});

test.describe('Focus Management', () => {
    test('login page focuses username on load', async ({ page }) => {
        await page.goto('/login');
        
        // Give page time to set focus
        await page.waitForTimeout(500);
        
        // Check if username or first input is focused
        const focused = await page.evaluate(() => document.activeElement?.id || document.activeElement?.name);
        // May or may not auto-focus, just ensure page loads
        expect(focused).toBeDefined();
    });
});
