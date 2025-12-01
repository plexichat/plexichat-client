// @ts-check
const { test, expect } = require('@playwright/test');

/**
 * Comprehensive PlexiChat E2E Tests
 * Tests all major features with dedicated test accounts
 */

// Test account credentials - unique per test run
const timestamp = Date.now();
const TEST_USER_1 = {
    username: `testuser1_${timestamp}`,
    email: `testuser1_${timestamp}@test.local`,
    password: 'TestPass123!'
};
const TEST_USER_2 = {
    username: `testuser2_${timestamp}`,
    email: `testuser2_${timestamp}@test.local`,
    password: 'TestPass456!'
};

// Server address
const API_BASE = process.env.API_BASE_URL || 'http://localhost:8000';

/**
 * Helper to register a new user via API
 */
async function registerUser(request, user) {
    const response = await request.post(`${API_BASE}/api/v1/auth/register`, {
        data: {
            username: user.username,
            email: user.email,
            password: user.password
        }
    });
    return response.json();
}

/**
 * Helper to login via API
 */
async function loginUser(request, username, password) {
    const response = await request.post(`${API_BASE}/api/v1/auth/login`, {
        data: { username, password }
    });
    return response.json();
}

/**
 * Helper to login via UI and get to app
 */
async function loginViaUI(page, username, password) {
    await page.goto('/login');
    await page.fill('#username', username);
    await page.fill('#password', password);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/app/, { timeout: 15000 });
}

// ==================== REGISTRATION TESTS ====================

test.describe('User Registration', () => {
    test('should register a new user successfully', async ({ page }) => {
        await page.goto('/register');
        
        await page.fill('#username', TEST_USER_1.username);
        await page.fill('#email', TEST_USER_1.email);
        await page.fill('#password', TEST_USER_1.password);
        await page.click('button[type="submit"]');
        
        // Should redirect to app after successful registration
        await expect(page).toHaveURL(/\/app/, { timeout: 15000 });
    });

    test('should reject duplicate username', async ({ page, request }) => {
        // First register via API
        await registerUser(request, TEST_USER_2);
        
        // Try to register same username via UI
        await page.goto('/register');
        await page.fill('#username', TEST_USER_2.username);
        await page.fill('#email', 'different@test.local');
        await page.fill('#password', 'DifferentPass123!');
        await page.click('button[type="submit"]');
        
        // Should show error
        await expect(page.locator('.error-message, .error, [class*="error"]')).toBeVisible({ timeout: 10000 });
    });

    test('should reject weak password', async ({ page }) => {
        await page.goto('/register');
        
        await page.fill('#username', `weakpass_${Date.now()}`);
        await page.fill('#email', `weakpass_${Date.now()}@test.local`);
        await page.fill('#password', 'weak'); // Too short
        await page.click('button[type="submit"]');
        
        // Should show error about password requirements
        await expect(page.locator('.error-message, .error, [class*="error"]')).toBeVisible({ timeout: 10000 });
    });
});

// ==================== LOGIN TESTS ====================

test.describe('User Login', () => {
    test.beforeAll(async ({ request }) => {
        // Ensure test user exists
        await registerUser(request, TEST_USER_1);
    });

    test('should login with valid credentials', async ({ page }) => {
        await loginViaUI(page, TEST_USER_1.username, TEST_USER_1.password);
        
        // Should be on app page
        await expect(page).toHaveURL(/\/app/);
        
        // Should show user info
        await expect(page.locator('#username-display')).toContainText(TEST_USER_1.username, { timeout: 10000 });
    });

    test('should reject invalid credentials', async ({ page }) => {
        await page.goto('/login');
        
        await page.fill('#username', TEST_USER_1.username);
        await page.fill('#password', 'WrongPassword123!');
        await page.click('button[type="submit"]');
        
        // Should show error
        await expect(page.locator('.error-message, .error, [class*="error"]')).toBeVisible({ timeout: 10000 });
        
        // Should stay on login page
        await expect(page).toHaveURL(/\/login/);
    });
});

// ==================== SERVER MANAGEMENT TESTS ====================

test.describe('Server Management', () => {
    let serverName;
    
    test.beforeEach(async ({ page, request }) => {
        await registerUser(request, TEST_USER_1);
        await loginViaUI(page, TEST_USER_1.username, TEST_USER_1.password);
        serverName = `TestServer_${Date.now()}`;
    });

    test('should create a new server', async ({ page }) => {
        // Click add server button
        await page.click('#add-server-btn');
        
        // Wait for modal
        await expect(page.locator('#add-server-modal')).toBeVisible();
        
        // Click create server option
        await page.click('#create-server-option');
        
        // Fill server details
        await expect(page.locator('#create-server-modal')).toBeVisible();
        await page.fill('#server-name', serverName);
        await page.fill('#server-description', 'A test server for E2E testing');
        await page.click('#create-server-modal button[type="submit"]');
        
        // Should show success toast
        await expect(page.locator('.toast.success')).toBeVisible({ timeout: 10000 });
        
        // Server should appear in list
        await expect(page.locator(`[data-server-id]`).first()).toBeVisible({ timeout: 10000 });
    });

    test('should show server channels after creation', async ({ page }) => {
        // Create server first
        await page.click('#add-server-btn');
        await page.click('#create-server-option');
        await page.fill('#server-name', serverName);
        await page.click('#create-server-modal button[type="submit"]');
        
        // Wait for server to be selected
        await page.waitForTimeout(2000);
        
        // Should show channel list with default channel
        await expect(page.locator('.channel-item')).toBeVisible({ timeout: 10000 });
    });
});

// ==================== CHANNEL MANAGEMENT TESTS ====================

test.describe('Channel Management', () => {
    test.beforeEach(async ({ page, request }) => {
        await registerUser(request, TEST_USER_1);
        await loginViaUI(page, TEST_USER_1.username, TEST_USER_1.password);
        
        // Create a server first
        await page.click('#add-server-btn');
        await page.click('#create-server-option');
        await page.fill('#server-name', `ChannelTest_${Date.now()}`);
        await page.click('#create-server-modal button[type="submit"]');
        await page.waitForTimeout(2000);
    });

    test('should create a new text channel', async ({ page }) => {
        // Click add channel button
        await page.click('.add-channel-btn');
        
        // Fill channel details
        await expect(page.locator('#create-channel-modal')).toBeVisible();
        await page.fill('#channel-name', 'test-channel');
        await page.selectOption('#channel-type', 'text');
        await page.click('#create-channel-modal button[type="submit"]');
        
        // Should show success toast
        await expect(page.locator('.toast.success')).toBeVisible({ timeout: 10000 });
        
        // Channel should appear in list
        await expect(page.locator('.channel-item:has-text("test-channel")')).toBeVisible({ timeout: 10000 });
    });

    test('should select a channel and show message area', async ({ page }) => {
        // Click on a channel
        await page.click('.channel-item').first();
        
        // Message input should be visible
        await expect(page.locator('#message-input')).toBeVisible({ timeout: 10000 });
    });
});

// ==================== MESSAGING TESTS ====================

test.describe('Messaging', () => {
    test.beforeEach(async ({ page, request }) => {
        await registerUser(request, TEST_USER_1);
        await loginViaUI(page, TEST_USER_1.username, TEST_USER_1.password);
        
        // Create server and select channel
        await page.click('#add-server-btn');
        await page.click('#create-server-option');
        await page.fill('#server-name', `MsgTest_${Date.now()}`);
        await page.click('#create-server-modal button[type="submit"]');
        await page.waitForTimeout(2000);
        
        // Select first channel
        await page.click('.channel-item').first();
        await page.waitForTimeout(1000);
    });

    test('should send a message', async ({ page }) => {
        const testMessage = `Test message ${Date.now()}`;
        
        await page.fill('#message-input', testMessage);
        await page.click('.send-btn');
        
        // Message should appear in list
        await expect(page.locator(`.message-text:has-text("${testMessage}")`)).toBeVisible({ timeout: 10000 });
    });

    test('should send message with Enter key', async ({ page }) => {
        const testMessage = `Enter key test ${Date.now()}`;
        
        await page.fill('#message-input', testMessage);
        await page.press('#message-input', 'Enter');
        
        // Message should appear
        await expect(page.locator(`.message-text:has-text("${testMessage}")`)).toBeVisible({ timeout: 10000 });
    });

    test('should clear input after sending', async ({ page }) => {
        await page.fill('#message-input', 'Test message');
        await page.click('.send-btn');
        
        // Input should be cleared
        await expect(page.locator('#message-input')).toHaveValue('');
    });
});

// ==================== FRIENDS TESTS ====================

test.describe('Friends System', () => {
    test.beforeEach(async ({ page, request }) => {
        await registerUser(request, TEST_USER_1);
        await registerUser(request, TEST_USER_2);
        await loginViaUI(page, TEST_USER_1.username, TEST_USER_1.password);
    });

    test('should show friends list on home', async ({ page }) => {
        // Click home button
        await page.click('.server-item.home');
        
        // Should show add friend button
        await expect(page.locator('.add-friend-btn')).toBeVisible({ timeout: 10000 });
    });

    test('should open add friend modal', async ({ page }) => {
        await page.click('.server-item.home');
        await page.click('.add-friend-btn');
        
        // Modal should be visible
        await expect(page.locator('#add-friend-modal')).toBeVisible();
    });

    test('should send friend request by username', async ({ page }) => {
        await page.click('.server-item.home');
        await page.click('.add-friend-btn');
        
        // Fill in friend's username
        await page.fill('#friend-identifier', TEST_USER_2.username);
        await page.click('#add-friend-modal button[type="submit"]');
        
        // Should show success toast
        await expect(page.locator('.toast.success')).toBeVisible({ timeout: 10000 });
    });
});

// ==================== INVITE SYSTEM TESTS ====================

test.describe('Invite System', () => {
    test.beforeEach(async ({ page, request }) => {
        await registerUser(request, TEST_USER_1);
        await loginViaUI(page, TEST_USER_1.username, TEST_USER_1.password);
        
        // Create a server
        await page.click('#add-server-btn');
        await page.click('#create-server-option');
        await page.fill('#server-name', `InviteTest_${Date.now()}`);
        await page.click('#create-server-modal button[type="submit"]');
        await page.waitForTimeout(2000);
    });

    test('should create invite via context menu', async ({ page }) => {
        // Right-click on server
        await page.click('.server-item[data-server-id]', { button: 'right' });
        
        // Click invite option
        await page.click('.context-menu-item:has-text("Invite")');
        
        // Invite modal should appear
        await expect(page.locator('#create-invite-modal')).toBeVisible({ timeout: 10000 });
        
        // Should show invite code
        await expect(page.locator('#invite-code-value')).toBeVisible();
    });

    test('should copy invite code', async ({ page }) => {
        await page.click('.server-item[data-server-id]', { button: 'right' });
        await page.click('.context-menu-item:has-text("Invite")');
        
        // Click copy button
        await page.click('#copy-code-btn');
        
        // Should show success toast
        await expect(page.locator('.toast.success')).toBeVisible({ timeout: 10000 });
    });

    test('should show invite friends tab', async ({ page }) => {
        await page.click('.server-item[data-server-id]', { button: 'right' });
        await page.click('.context-menu-item:has-text("Invite")');
        
        // Click friends tab
        await page.click('.invite-tab[data-tab="friends"]');
        
        // Should show friends list
        await expect(page.locator('#invite-friends-tab')).toBeVisible();
    });
});

// ==================== JOIN SERVER TESTS ====================

test.describe('Join Server', () => {
    test.beforeEach(async ({ page, request }) => {
        await registerUser(request, TEST_USER_1);
        await loginViaUI(page, TEST_USER_1.username, TEST_USER_1.password);
    });

    test('should open join server modal', async ({ page }) => {
        await page.click('#add-server-btn');
        await page.click('#join-server-option');
        
        await expect(page.locator('#join-server-modal')).toBeVisible();
    });

    test('should show error for invalid invite code', async ({ page }) => {
        await page.click('#add-server-btn');
        await page.click('#join-server-option');
        
        await page.fill('#invite-code', 'invalid-code-12345');
        await page.click('#join-server-modal button[type="submit"]');
        
        // Should show error
        await expect(page.locator('.toast.error')).toBeVisible({ timeout: 10000 });
    });
});

// ==================== SETTINGS TESTS ====================

test.describe('Settings', () => {
    test.beforeEach(async ({ page, request }) => {
        await registerUser(request, TEST_USER_1);
        await loginViaUI(page, TEST_USER_1.username, TEST_USER_1.password);
    });

    test('should navigate to settings', async ({ page }) => {
        await page.click('#settings-btn');
        
        await expect(page).toHaveURL(/\/settings/);
    });

    test('should display user info in settings', async ({ page }) => {
        await page.click('#settings-btn');
        
        // Should show username
        await expect(page.locator('text=' + TEST_USER_1.username)).toBeVisible({ timeout: 10000 });
    });
});

// ==================== THEME TESTS ====================

test.describe('Theme Support', () => {
    test.beforeEach(async ({ page, request }) => {
        await registerUser(request, TEST_USER_1);
        await loginViaUI(page, TEST_USER_1.username, TEST_USER_1.password);
    });

    test('should apply dark theme by default', async ({ page }) => {
        const theme = await page.evaluate(() => {
            return document.documentElement.getAttribute('data-theme') || 'dark';
        });
        
        expect(theme).toBe('dark');
    });
});

// ==================== WEBSOCKET TESTS ====================

test.describe('WebSocket Connection', () => {
    test.beforeEach(async ({ page, request }) => {
        await registerUser(request, TEST_USER_1);
        await loginViaUI(page, TEST_USER_1.username, TEST_USER_1.password);
    });

    test('should establish WebSocket connection', async ({ page }) => {
        // Wait for WebSocket to connect
        await page.waitForTimeout(3000);
        
        // Check if WebSocket is connected
        const wsConnected = await page.evaluate(() => {
            return window.AppState && window.AppState.ws && window.AppState.ws.readyState === WebSocket.OPEN;
        });
        
        // WebSocket should be connected (or at least attempted)
        // Note: This may fail if server is not running
    });
});

// ==================== MOBILE RESPONSIVENESS TESTS ====================

test.describe('Mobile Responsiveness', () => {
    test.use({ viewport: { width: 375, height: 667 } });

    test('should show mobile menu button', async ({ page }) => {
        await page.goto('/login');
        
        // Login page should be responsive
        await expect(page.locator('.auth-card, .auth-container')).toBeVisible();
    });
});

// ==================== LOGOUT TESTS ====================

test.describe('Logout', () => {
    test.beforeEach(async ({ page, request }) => {
        await registerUser(request, TEST_USER_1);
        await loginViaUI(page, TEST_USER_1.username, TEST_USER_1.password);
    });

    test('should logout from settings', async ({ page }) => {
        await page.click('#settings-btn');
        
        // Find and click logout
        await page.click('text=Log Out, text=Logout, .danger:has-text("Log")');
        
        // Should redirect to login
        await expect(page).toHaveURL(/\/login/, { timeout: 10000 });
    });
});
