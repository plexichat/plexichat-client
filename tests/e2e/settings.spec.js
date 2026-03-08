// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers');

test.describe('Settings appearance', () => {
    test('settings page loads without CSP console violations', async ({ page }) => {
        const consoleMessages = [];
        page.on('console', message => consoleMessages.push(message.text()));

        const { session } = await authenticateWithMocks(page, { api: { settings: {} } });
        expect(session.status).toBe(200);

        await page.goto('/settings');
        await page.locator('a[href="#security"]').click();
        await expect(page.locator('#security-section')).toBeVisible();

        const cspMessages = consoleMessages.filter(message => message.includes('Content-Security-Policy'));
        expect(cspMessages).toEqual([]);
    });

    test('settings page hydrates saved appearance preferences from local storage', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            localStorage: {
                'plexichat-theme': 'forest',
                'plexichat-accent': '#6366f1',
                'plexichat-layout-mode': 'mobile',
                'plexichat-font-size': '18',
                'plexichat-compact': 'true',
                'plexichat-hide-timestamps': 'true',
                'plexichat-collapsible-sidebar': 'true',
            },
            api: { settings: {} },
        });
        expect(session.status).toBe(200);

        await page.goto('/settings');
        await page.locator('a[href="#appearance"]').click();
        await expect(page.locator('#appearance-section')).toBeVisible();

        await expect(page.locator('html')).toHaveAttribute('data-theme', 'forest');
        await expect(page.locator('body')).toHaveClass(/theme-mobile/);
        await expect(page.locator('body')).toHaveClass(/compact-mode/);
        await expect(page.locator('body')).toHaveClass(/hide-timestamps/);
        await expect(page.locator('input[name="theme"][value="forest"]')).toBeChecked();
        await expect(page.locator('input[name="accent"][value="#6366f1"]')).toBeChecked();
        await expect(page.locator('input[name="layout-mode"][value="mobile"]')).toBeChecked();
        await expect(page.locator('#font-size-value')).toHaveText('18px');
        await expect(page.locator('#compact-mode')).toBeChecked();
        await expect(page.locator('#always-show-timestamps')).not.toBeChecked();
        await expect(page.locator('#collapsible-sidebar')).toBeChecked();
    });

    test('settings page updates appearance controls live and persists them', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, { api: { settings: {} } });
        expect(session.status).toBe(200);

        await page.goto('/settings');
        await page.locator('a[href="#appearance"]').click();
        await expect(page.locator('#appearance-section')).toBeVisible();

        await page.locator('.theme-option').filter({ has: page.locator('input[name="theme"][value="light"]') }).click();
        await page.locator('.accent-option').filter({ has: page.locator('input[name="accent"][value="#f97316"]') }).click();
        await page.locator('.layout-mode-option').filter({ has: page.locator('input[name="layout-mode"][value="mobile"]') }).click();
        await page.locator('label.toggle').filter({ has: page.locator('#compact-mode') }).click();
        await page.locator('label.toggle').filter({ has: page.locator('#always-show-timestamps') }).click();
        await page.locator('label.toggle').filter({ has: page.locator('#collapsible-sidebar') }).click();
        await page.locator('#font-size').evaluate((el) => {
            el.value = '17';
            el.dispatchEvent(new Event('input', { bubbles: true }));
        });

        await expect(page.locator('#font-size-value')).toHaveText('17px');
        await expect(page.locator('body')).toHaveClass(/theme-mobile/);
        await expect(page.locator('body')).toHaveClass(/compact-mode/);
        await expect(page.locator('body')).toHaveClass(/hide-timestamps/);

        const state = await page.evaluate(() => ({
            theme: document.documentElement.getAttribute('data-theme'),
            accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
            layout: localStorage.getItem('plexichat-layout-mode'),
            fontSize: localStorage.getItem('plexichat-font-size'),
            compact: localStorage.getItem('plexichat-compact'),
            hideTimestamps: localStorage.getItem('plexichat-hide-timestamps'),
            collapsibleSidebar: localStorage.getItem('plexichat-collapsible-sidebar'),
        }));

        expect(state).toEqual({
            theme: 'light',
            accent: '#f97316',
            layout: 'mobile',
            fontSize: '17',
            compact: 'true',
            hideTimestamps: 'true',
            collapsibleSidebar: 'true',
        });
    });
});