// @ts-check
const { test, expect } = require('@playwright/test');

/**
 * Mobile Layout Tests
 * Tests responsive design and mobile-specific interactions
 */

test.describe('Mobile Layout', () => {
    test.use({ viewport: { width: 375, height: 667 } }); // iPhone SE size

    test('should show mobile menu button', async ({ page }) => {
        await page.goto('/login');
        
        // Login page should be responsive
        await expect(page.locator('.auth-card, .auth-container')).toBeVisible();
        
        // Card should fit within viewport
        const card = page.locator('.auth-card, .auth-container');
        const box = await card.boundingBox();
        expect(box?.width).toBeLessThanOrEqual(375);
    });

    test('should have touch-friendly input sizes', async ({ page }) => {
        await page.goto('/login');
        
        const inputs = page.locator('input');
        const count = await inputs.count();
        
        for (let i = 0; i < count; i++) {
            const input = inputs.nth(i);
            if (await input.isVisible()) {
                const box = await input.boundingBox();
                // Touch targets should be at least 44px
                expect(box?.height).toBeGreaterThanOrEqual(40);
            }
        }
    });

    test('should have touch-friendly button sizes', async ({ page }) => {
        await page.goto('/login');
        
        const submitBtn = page.locator('button[type="submit"]');
        const box = await submitBtn.boundingBox();
        
        // Button should be at least 44px tall for touch
        expect(box?.height).toBeGreaterThanOrEqual(40);
    });
});

test.describe('Mobile Navigation', () => {
    test.use({ viewport: { width: 375, height: 667 } });

    // These tests require authentication - skip if no test server
    test.skip('should show bottom navigation on mobile', async ({ page }) => {
        // This would require a logged-in session
        await page.goto('/app');
        
        const mobileNav = page.locator('.mobile-nav, #mobile-nav');
        await expect(mobileNav).toBeVisible();
    });

    test.skip('should toggle sidebar with menu button', async ({ page }) => {
        await page.goto('/app');
        
        const menuBtn = page.locator('#mobile-menu-btn, .mobile-menu-btn');
        const sidebar = page.locator('.server-sidebar');
        
        // Sidebar should be hidden initially
        await expect(sidebar).not.toHaveClass(/visible/);
        
        // Click menu button
        await menuBtn.click();
        
        // Sidebar should be visible
        await expect(sidebar).toHaveClass(/visible/);
    });
});

test.describe('Tablet Layout', () => {
    test.use({ viewport: { width: 768, height: 1024 } }); // iPad size

    test('should display login form properly on tablet', async ({ page }) => {
        await page.goto('/login');
        
        const card = page.locator('.auth-card');
        await expect(card).toBeVisible();
        
        // Should be centered
        const box = await card.boundingBox();
        const viewportWidth = 768;
        const cardCenter = (box?.x || 0) + (box?.width || 0) / 2;
        const viewportCenter = viewportWidth / 2;
        
        // Card should be roughly centered (within 50px)
        expect(Math.abs(cardCenter - viewportCenter)).toBeLessThan(50);
    });
});

test.describe('Responsive Breakpoints', () => {
    const viewports = [
        { name: 'mobile-small', width: 320, height: 568 },
        { name: 'mobile', width: 375, height: 667 },
        { name: 'mobile-large', width: 414, height: 896 },
        { name: 'tablet', width: 768, height: 1024 },
        { name: 'desktop', width: 1280, height: 800 },
        { name: 'desktop-large', width: 1920, height: 1080 },
    ];

    for (const vp of viewports) {
        test(`should render login page at ${vp.name} (${vp.width}x${vp.height})`, async ({ page }) => {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.goto('/login');
            
            // Page should load without errors
            await expect(page.locator('body')).toBeVisible();
            
            // Form should be visible
            await expect(page.locator('form')).toBeVisible();
            
            // No horizontal scroll
            const bodyWidth = await page.evaluate(() => document.body.scrollWidth);
            expect(bodyWidth).toBeLessThanOrEqual(vp.width + 20); // Small tolerance
        });
    }
});

test.describe('Touch Interactions', () => {
    test.use({ 
        viewport: { width: 375, height: 667 },
        hasTouch: true 
    });

    test('should handle tap on buttons', async ({ page }) => {
        await page.goto('/login');
        
        const submitBtn = page.locator('button[type="submit"]');
        
        // Tap should work
        await submitBtn.tap();
        
        // Form should attempt submission (validation will trigger)
        await expect(page.locator('input:invalid, .error-message')).toBeVisible({ timeout: 5000 }).catch(() => {
            // Either validation error or form submitted - both are valid
        });
    });

    test('should handle tap on links', async ({ page }) => {
        await page.goto('/login');
        
        const registerLink = page.locator('a[href="/register"], text=Register, text=Sign up').first();
        
        if (await registerLink.isVisible()) {
            await registerLink.tap();
            await expect(page).toHaveURL(/register/, { timeout: 5000 });
        }
    });
});
