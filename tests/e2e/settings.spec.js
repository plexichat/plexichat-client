// @ts-check
const { test, expect } = require('@playwright/test');

/**
 * Settings Page Tests
 * Tests settings UI elements and interactions
 */

test.describe('Settings Page', () => {
    test.beforeEach(async ({ page }) => {
        await page.context().clearCookies();
    });

    test('should redirect to login when not authenticated', async ({ page }) => {
        await page.goto('/settings');
        await expect(page).toHaveURL(/login/, { timeout: 10000 });
    });
});

test.describe('Settings UI Elements', () => {
    test('login page has server address field', async ({ page }) => {
        await page.goto('/login');
        
        const serverInput = page.locator('#server-address, input[name="server_address"]');
        await expect(serverInput).toBeVisible();
    });

    test('login page remembers server address', async ({ page }) => {
        await page.goto('/login');
        
        // Set a custom server address
        const serverInput = page.locator('#server-address, input[name="server_address"]');
        await serverInput.fill('https://custom.server.com');
        
        // Submit form (will fail but should save address)
        await page.fill('#username', 'test');
        await page.fill('#password', 'test');
        await page.click('button[type="submit"]');
        
        // Wait for error
        await page.waitForTimeout(1000);
        
        // Reload and check if address is remembered
        await page.reload();
        await expect(serverInput).toHaveValue('https://custom.server.com');
    });
});
