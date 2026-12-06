// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks, mockPlexiApi, seedLocalStorage, createSession } = require('./helpers.cjs');

test.describe('Auth flow', () => {
    test('failed login shows an error without crashing', async ({ page }) => {
        await seedLocalStorage(page, { plexichat_server_url: 'https://example.com' });
        await mockPlexiApi(page, {
            loginFailure: {
                status: 401,
                body: { error: { message: 'Invalid credentials' } },
            },
        });

        // Override the login handler to force a failure.
        await page.context().route('**/api/v1/auth/login', route => {
            route.fulfill({
                status: 401,
                contentType: 'application/json',
                body: JSON.stringify({ error: { message: 'Invalid credentials' } }),
            });
        });

        await page.goto('/login');
        await page.locator('#username').fill('nobody');
        await page.locator('#password').fill('wrongpassword');
        await page.locator('#login-form button[type="submit"]').click();

        await expect(page.locator('#error-message, .error-message, #login-error').first()).toBeVisible();
    });

    test('login via UI posts credentials and lands on the app', async ({ page }) => {
        await seedLocalStorage(page, { plexichat_server_url: 'https://example.com' });
        await mockPlexiApi(page, { servers: [], relationships: [] });

        const loginRequest = page.waitForRequest(request =>
            request.url().includes('/api/v1/auth/login') && request.method() === 'POST'
        );

        const { status } = await createSession(page, {
            useLoginUi: true,
            user: { id: 'pw-user', username: 'playwright' },
        });
        expect(status).toBe(200);

        const request = await loginRequest;
        expect(request.postDataJSON()).toMatchObject({
            username: 'playwright',
        });
        await expect(page).toHaveURL(/\/app(?:\/friends)?$/);
    });

    test('logout posts to the logout endpoint and returns to auth', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [], settings: {} },
        });
        expect(session.status).toBe(200);

        // Accept the confirm dialog. Register before navigating so a fast click
        // under CPU contention can never outrun the handler.
        page.on('dialog', dialog => dialog.accept());
        await page.goto('/settings');
        await expect(page.locator('#logout-btn')).toBeVisible();

        // Wait for the actual logout POST (not just the URL) so the assertion
        // proves the endpoint was hit even if the client redirect races.
        const logoutRequest = page.waitForRequest(request =>
            request.url().includes('/api/v1/auth/logout') && request.method() === 'POST'
        );
        await page.locator('#logout-btn').click();
        const sent = await logoutRequest;
        expect(sent.url()).toContain('/api/v1/auth/logout');
        await expect(page).toHaveURL(/\/login|\/$/, { timeout: 10000 });
    });

    test('register form validates password mismatch', async ({ page }) => {
        await seedLocalStorage(page, { plexichat_server_url: 'https://example.com' });
        await mockPlexiApi(page);

        await page.goto('/register');
        await page.locator('#username').fill('newuser');
        await page.locator('#email').fill('newuser@example.com');
        await page.locator('#password').fill('Passw0rd!');
        await page.locator('#confirm-password').fill('Different1!');
        await page.locator('#register-form button[type="submit"]').click();

        await expect(page.locator('#error-message, .error-message, #register-error').first()).toBeVisible();
    });

    test('login form requires both fields', async ({ page }) => {
        await seedLocalStorage(page, { plexichat_server_url: 'https://example.com' });
        await mockPlexiApi(page);

        const loginPosts = [];
        page.on('request', request => {
            if (request.url().includes('/api/v1/auth/login') && request.method() === 'POST') {
                loginPosts.push(request);
            }
        });

        await page.goto('/login');
        // Fill only the username: the password input is `required`, so the
        // browser's constraint validation must block submission entirely.
        await page.locator('#username').fill('playwright');
        await page.locator('#password').fill('');
        await page.locator('#login-form button[type="submit"]').click();

        // The form is invalid (missing password) and stays on the login page
        // without issuing a single login POST.
        const formValid = await page.locator('#login-form').evaluate(form => form.checkValidity());
        expect(formValid).toBe(false);
        await expect(page).toHaveURL(/\/login$/);
        expect(loginPosts.length).toBe(0);
    });
});
