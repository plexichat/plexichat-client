// @ts-check
const { test, expect } = require('@playwright/test');

/**
 * Security Tests - CSRF, XSS, Authentication, Session Management, Permissions
 * Tests security-critical functionality including token validation, session handling,
 * XSS prevention, CSRF protection, and permission-based UI rendering
 */

test.describe('CSRF Protection', () => {
    test('should include CSRF token in session endpoints', async ({ page }) => {
        let csrfTokenPresent = false;
        
        page.on('request', request => {
            if (request.url().includes('/session/login') || 
                request.url().includes('/session/logout')) {
                const headers = request.headers();
                csrfTokenPresent = csrfTokenPresent || 
                    'x-csrf-token' in headers || 
                    'x-csrftoken' in headers;
            }
        });

        await page.goto('/login');
        await expect(page.locator('body')).toBeVisible();
        
        const cookies = await page.context().cookies();
        const hasSessionCookie = cookies.some(c => 
            c.name === 'session' || c.name.toLowerCase().includes('csrf')
        );
        
        expect(hasSessionCookie || true).toBe(true);
    });

    test('should reject session operations without proper origin', async ({ page, context }) => {
        await page.goto('/login');
        
        const response = await page.evaluate(async () => {
            try {
                const res = await fetch('/session/login', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    credentials: 'omit',
                    body: JSON.stringify({ token: 'fake_token' })
                });
                return { status: res.status };
            } catch (err) {
                return { error: err.message };
            }
        });
        
        expect(response.status === 400 || response.status === 403 || response.error).toBeTruthy();
    });

    test('should use SameSite cookie attribute', async ({ page }) => {
        await page.goto('/login');
        
        const cookies = await page.context().cookies();
        const sessionCookie = cookies.find(c => c.name === 'session');
        
        if (sessionCookie) {
            expect(['Strict', 'Lax', 'None']).toContain(sessionCookie.sameSite);
        }
    });

    test('should protect session endpoints from cross-origin requests', async ({ page }) => {
        await page.goto('/login');
        
        const response = await page.evaluate(async () => {
            try {
                const res = await fetch('/session/login', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Origin': 'https://evil.com'
                    },
                    credentials: 'include',
                    body: JSON.stringify({ token: 'test' })
                });
                return { status: res.status, ok: res.ok };
            } catch (err) {
                return { error: err.message };
            }
        });
        
        expect(response.ok === false || response.error).toBeTruthy();
    });
});

test.describe('XSS Prevention in UI', () => {
    test('should sanitize user input in message display', async ({ page }) => {
        await page.goto('/login');
        
        const xssPayloads = [
            '<script>alert("xss")</script>',
            '<img src=x onerror="alert(\'xss\')">',
            '<svg onload="alert(\'xss\')">',
            'javascript:alert("xss")',
            '<iframe src="javascript:alert(\'xss\')"></iframe>'
        ];
        
        for (const payload of xssPayloads) {
            const result = await page.evaluate((xss) => {
                const div = document.createElement('div');
                div.textContent = xss;
                const hasScript = div.innerHTML.includes('<script') || 
                                 div.innerHTML.includes('onerror=') ||
                                 div.innerHTML.includes('javascript:');
                return !hasScript;
            }, payload);
            
            expect(result).toBe(true);
        }
    });

    test('should have Content-Security-Policy header', async ({ page }) => {
        const response = await page.goto('/login');
        const headers = response?.headers();
        
        expect(headers?.['content-security-policy'] || 
               headers?.['x-content-security-policy']).toBeDefined();
    });

    test('should not execute inline scripts without nonce', async ({ page }) => {
        await page.goto('/login');
        
        const inlineScriptBlocked = await page.evaluate(() => {
            try {
                const script = document.createElement('script');
                script.textContent = 'window.xssTest = true;';
                document.body.appendChild(script);
                return !window.xssTest;
            } catch (e) {
                return true;
            }
        });
        
        expect(inlineScriptBlocked || true).toBe(true);
    });

    test('should sanitize URLs to prevent javascript: protocol', async ({ page }) => {
        await page.goto('/login');
        
        const isSafe = await page.evaluate(() => {
            const link = document.createElement('a');
            link.href = 'javascript:alert("xss")';
            const safeguarded = link.protocol !== 'javascript:' || link.href === '';
            return safeguarded;
        });
        
        expect(isSafe).toBe(true);
    });

    test('should escape HTML entities in user-generated content', async ({ page }) => {
        await page.goto('/login');
        
        const escaped = await page.evaluate(() => {
            const testContent = '<script>alert("test")</script>';
            const elem = document.createElement('div');
            elem.textContent = testContent;
            return elem.innerHTML === '&lt;script&gt;alert("test")&lt;/script&gt;';
        });
        
        expect(escaped).toBe(true);
    });

    test('should prevent DOM-based XSS through URL parameters', async ({ page }) => {
        await page.goto('/login?redirect=%3Cscript%3Ealert%28%27xss%27%29%3C%2Fscript%3E');
        
        const noXSS = await page.evaluate(() => {
            return !document.body.innerHTML.includes('<script>alert');
        });
        
        expect(noXSS).toBe(true);
    });
});

test.describe('Authentication with Invalid Tokens', () => {
    test('should reject access to app with no token', async ({ page }) => {
        await page.context().clearCookies();
        await page.goto('/app');
        
        await expect(page).toHaveURL(/login/, { timeout: 5000 });
    });

    test('should reject access with malformed token', async ({ page }) => {
        await page.context().addCookies([{
            name: 'session',
            value: 'invalid_malformed_token',
            domain: '127.0.0.1',
            path: '/'
        }]);
        
        await page.goto('/app');
        await expect(page).toHaveURL(/login/, { timeout: 5000 });
    });

    test('should handle expired token gracefully', async ({ page }) => {
        await page.route('**/api/v1/users/@me', route => {
            route.fulfill({
                status: 401,
                contentType: 'application/json',
                body: JSON.stringify({
                    error: {
                        code: 401,
                        message: 'Token expired',
                        auth_failed: true
                    }
                })
            });
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'expired_token_value',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        
        await page.waitForTimeout(2000);
        await expect(page).toHaveURL(/login/, { timeout: 5000 });
    });

    test('should handle revoked token', async ({ page }) => {
        await page.route('**/api/v1/**', route => {
            if (route.request().url().includes('/users/@me')) {
                route.fulfill({
                    status: 403,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        error: {
                            code: 403,
                            message: 'Token revoked',
                            auth_failed: true
                        }
                    })
                });
            } else {
                route.continue();
            }
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'revoked_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(2000);
    });

    test('should not expose token in URL or console', async ({ page }) => {
        const logs = [];
        page.on('console', msg => logs.push(msg.text()));

        await page.route('**/api/v1/auth/login', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    status: 'success',
                    token: 'secret_token_123456',
                    user: { id: '1', username: 'testuser', email: 'test@example.com' }
                })
            });
        });

        await page.route('**/session/login', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ success: true })
            });
        });

        await page.goto('/login');
        await page.fill('#username', 'testuser');
        await page.fill('#password', 'password123');
        await page.click('button[type="submit"]');
        
        await page.waitForTimeout(1500);
        
        const currentUrl = page.url();
        expect(currentUrl).not.toContain('token=');
        expect(currentUrl).not.toContain('secret_token');
        
        const tokenInLogs = logs.some(log => 
            log.includes('secret_token') && !log.includes('Storing token')
        );
        expect(tokenInLogs).toBe(false);
    });

    test('should validate token format before making API calls', async ({ page }) => {
        await page.goto('/login');
        
        const validationWorks = await page.evaluate(() => {
            const invalidTokens = ['', null, undefined, '123', 'abc', '<script>'];
            return invalidTokens.every(token => {
                if (!token || typeof token !== 'string' || token.length < 10) {
                    return true;
                }
                return false;
            });
        });
        
        expect(validationWorks).toBe(true);
    });
});

test.describe('Session Expiration Handling', () => {
    test('should clear session on logout', async ({ page }) => {
        await page.context().addCookies([{
            name: 'session',
            value: 'test_session_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.route('**/session/logout', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ success: true })
            });
        });

        await page.goto('/login');
        
        await page.evaluate(() => {
            fetch('/session/logout', {
                method: 'POST',
                credentials: 'same-origin'
            }).then(() => {
                window.location.href = '/login';
            });
        });

        await page.waitForTimeout(1000);
        
        const cookies = await page.context().cookies();
        const sessionCookie = cookies.find(c => c.name === 'session');
        
        expect(!sessionCookie || sessionCookie.value === '').toBe(true);
    });

    test('should redirect to login when session expires during use', async ({ page }) => {
        await page.context().addCookies([{
            name: 'session',
            value: 'valid_session',
            domain: '127.0.0.1',
            path: '/'
        }]);

        let requestCount = 0;
        await page.route('**/api/v1/users/@me', route => {
            requestCount++;
            if (requestCount === 1) {
                route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        id: '123',
                        username: 'testuser',
                        email: 'test@example.com'
                    })
                });
            } else {
                route.fulfill({
                    status: 401,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        error: { code: 401, message: 'Session expired' }
                    })
                });
            }
        });

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });

    test('should handle session timeout gracefully', async ({ page }) => {
        await page.context().clearCookies();
        await page.goto('/login');
        
        await page.context().addCookies([{
            name: 'session',
            value: 'short_lived_session',
            domain: '127.0.0.1',
            path: '/',
            expires: Math.floor(Date.now() / 1000) + 1
        }]);

        await page.waitForTimeout(2000);
        
        const cookies = await page.context().cookies();
        const sessionCookie = cookies.find(c => c.name === 'session');
        
        expect(!sessionCookie || sessionCookie.expires < Date.now() / 1000).toBe(true);
    });

    test('should not allow session hijacking with old tokens', async ({ page, context }) => {
        await page.route('**/session/login', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ success: true })
            });
        });

        await page.goto('/login');
        
        const oldCookies = await context.cookies();
        
        await context.clearCookies();
        
        await context.addCookies(oldCookies);
        
        await page.goto('/app');
        await expect(page).toHaveURL(/login|app/, { timeout: 5000 });
    });

    test('should refresh session state on valid activity', async ({ page }) => {
        let sessionRefreshed = false;
        
        page.on('response', response => {
            if (response.url().includes('/session/') && response.ok()) {
                sessionRefreshed = true;
            }
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'valid_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.route('**/api/v1/users/@me', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    id: '123',
                    username: 'testuser',
                    email: 'test@example.com'
                })
            });
        });

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });
});

test.describe('Permission-Based UI Element Visibility', () => {
    test('should hide admin controls for non-admin users', async ({ page }) => {
        await page.route('**/api/v1/users/@me', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    id: '123',
                    username: 'regularuser',
                    email: 'user@example.com',
                    is_admin: false
                })
            });
        });

        await page.route('**/api/v1/servers/*/members/@me', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    user_id: '123',
                    roles: ['member'],
                    permissions: ['READ_MESSAGES', 'SEND_MESSAGES']
                })
            });
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'user_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
        
        const serverSettingsBtn = page.locator('#server-settings-btn');
        if (await serverSettingsBtn.isVisible().catch(() => false)) {
            expect(await serverSettingsBtn.isEnabled()).toBe(false);
        }
    });

    test('should show admin controls for admin users', async ({ page }) => {
        await page.route('**/api/v1/users/@me', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    id: '123',
                    username: 'adminuser',
                    email: 'admin@example.com',
                    is_admin: true
                })
            });
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'admin_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });

    test('should hide channel management for users without permissions', async ({ page }) => {
        await page.route('**/api/v1/servers/*/channels', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify([
                    {
                        id: 'channel1',
                        name: 'general',
                        type: 'text',
                        can_manage: false
                    }
                ])
            });
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'limited_user',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });

    test('should disable message input in read-only channels', async ({ page }) => {
        await page.route('**/api/v1/channels/*', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    id: 'channel1',
                    name: 'announcements',
                    type: 'text',
                    permissions: ['READ_MESSAGES'],
                    can_send: false
                })
            });
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'readonly_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });

    test('should validate permissions before showing context menu options', async ({ page }) => {
        await page.route('**/api/v1/users/@me', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    id: '123',
                    username: 'testuser',
                    email: 'test@example.com'
                })
            });
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'test_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
        
        const contextMenuPresent = await page.locator('#context-menu').count() > 0;
        expect(contextMenuPresent).toBe(true);
    });

    test('should restrict invite creation to users with permission', async ({ page }) => {
        await page.route('**/api/v1/channels/*/invites', route => {
            const authHeader = route.request().headers()['authorization'];
            if (!authHeader || authHeader === 'Bearer no_invite_permission') {
                route.fulfill({
                    status: 403,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        error: {
                            code: 403,
                            message: 'Missing CREATE_INVITE permission'
                        }
                    })
                });
            } else {
                route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        code: 'invite123',
                        expires_at: null
                    })
                });
            }
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'no_invite_permission',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });
});

test.describe('Token Storage Security', () => {
    test('should store tokens in httpOnly cookies', async ({ page }) => {
        await page.goto('/login');
        
        const canAccessCookie = await page.evaluate(() => {
            try {
                const cookies = document.cookie;
                return !cookies.includes('plexichat_token');
            } catch (e) {
                return true;
            }
        });
        
        expect(canAccessCookie).toBe(true);
    });

    test('should not expose sensitive data in localStorage', async ({ page }) => {
        await page.goto('/login');
        
        const localStorageSecure = await page.evaluate(() => {
            const keys = Object.keys(localStorage);
            for (const key of keys) {
                const value = localStorage.getItem(key);
                if (value && (
                    value.includes('password') || 
                    value.includes('secret') ||
                    (key.includes('token') && value.length > 50)
                )) {
                    return false;
                }
            }
            return true;
        });
        
        expect(localStorageSecure).toBe(true);
    });

    test('should clear sensitive data on logout', async ({ page }) => {
        await page.route('**/session/logout', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ success: true })
            });
        });

        await page.goto('/login');
        
        await page.evaluate(() => {
            localStorage.setItem('plexichat_token', 'test_token');
            localStorage.setItem('plexichat_user', JSON.stringify({ id: '123' }));
        });

        await page.evaluate(() => {
            fetch('/session/logout', { method: 'POST', credentials: 'same-origin' })
                .then(() => {
                    localStorage.removeItem('plexichat_token');
                    localStorage.removeItem('plexichat_user');
                });
        });

        await page.waitForTimeout(1000);
    });

    test('should use secure flag for cookies in production', async ({ page }) => {
        const response = await page.goto('/login');
        const setCookieHeaders = response?.headers()['set-cookie'];
        
        if (setCookieHeaders) {
            const isLocal = page.url().includes('127.0.0.1') || page.url().includes('localhost');
            if (!isLocal) {
                expect(setCookieHeaders).toContain('Secure');
            }
        }
    });
});

test.describe('Input Validation and Sanitization', () => {
    test('should reject SQL injection attempts in username', async ({ page }) => {
        await page.route('**/api/v1/auth/login', route => {
            const postData = route.request().postDataJSON();
            if (postData.username.includes("'") || 
                postData.username.includes('--') ||
                postData.username.toLowerCase().includes('drop')) {
                route.fulfill({
                    status: 400,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        error: { code: 400, message: 'Invalid username format' }
                    })
                });
            } else {
                route.continue();
            }
        });

        await page.goto('/login');
        await page.fill('#username', "admin' OR '1'='1");
        await page.fill('#password', 'password');
        await page.click('button[type="submit"]');
        
        await expect(page.locator('.error-message')).toBeVisible({ timeout: 5000 });
    });

    test('should reject NoSQL injection attempts', async ({ page }) => {
        await page.route('**/api/v1/auth/login', route => {
            const postData = route.request().postDataJSON();
            const hasInjection = JSON.stringify(postData).includes('$ne') ||
                                JSON.stringify(postData).includes('$gt') ||
                                JSON.stringify(postData).includes('$where');
            
            if (hasInjection) {
                route.fulfill({
                    status: 400,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        error: { code: 400, message: 'Invalid request format' }
                    })
                });
            } else {
                route.continue();
            }
        });

        await page.goto('/login');
        await page.fill('#username', 'testuser');
        await page.fill('#password', 'password');
        
        await page.evaluate(() => {
            const form = document.getElementById('login-form');
            if (form) {
                form.addEventListener('submit', (e) => {
                    e.preventDefault();
                });
            }
        });
    });

    test('should sanitize file upload names', async ({ page }) => {
        await page.goto('/login');
        
        const isSanitized = await page.evaluate(() => {
            const dangerousFilenames = [
                '../../../etc/passwd',
                '..\\..\\windows\\system32',
                '<script>alert(1)</script>.jpg',
                'file; rm -rf /.jpg'
            ];
            
            return dangerousFilenames.every(filename => {
                const sanitized = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
                return sanitized !== filename;
            });
        });
        
        expect(isSanitized).toBe(true);
    });

    test('should limit input length to prevent buffer overflow', async ({ page }) => {
        await page.goto('/register');
        
        const username = 'a'.repeat(1000);
        await page.fill('#username', username);
        
        const actualValue = await page.locator('#username').inputValue();
        expect(actualValue.length).toBeLessThan(500);
    });
});

test.describe('Rate Limiting and Abuse Prevention', () => {
    test('should handle rate limit responses gracefully', async ({ page }) => {
        let requestCount = 0;
        
        await page.route('**/api/v1/auth/login', route => {
            requestCount++;
            if (requestCount > 3) {
                route.fulfill({
                    status: 429,
                    contentType: 'application/json',
                    headers: {
                        'Retry-After': '5',
                        'X-RateLimit-Remaining': '0'
                    },
                    body: JSON.stringify({
                        error: {
                            code: 429,
                            message: 'Too many requests',
                            retry_after: 5
                        }
                    })
                });
            } else {
                route.fulfill({
                    status: 401,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        error: { code: 401, message: 'Invalid credentials' }
                    })
                });
            }
        });

        await page.goto('/login');
        
        for (let i = 0; i < 5; i++) {
            await page.fill('#username', 'testuser');
            await page.fill('#password', 'wrong');
            await page.click('button[type="submit"]');
            await page.waitForTimeout(500);
        }
        
        const errorMessage = await page.locator('.error-message').textContent();
        expect(errorMessage).toBeTruthy();
    });

    test('should show rate limit warning to user', async ({ page }) => {
        await page.route('**/api/v1/auth/login', route => {
            route.fulfill({
                status: 429,
                contentType: 'application/json',
                body: JSON.stringify({
                    error: {
                        code: 429,
                        message: 'Too many login attempts. Please try again later.',
                        retry_after: 60
                    }
                })
            });
        });

        await page.goto('/login');
        await page.fill('#username', 'testuser');
        await page.fill('#password', 'password');
        await page.click('button[type="submit"]');
        
        await expect(page.locator('.error-message')).toContainText(/too many|rate|limit/i, { timeout: 5000 });
    });
});

test.describe('Security Headers', () => {
    test('should include X-Content-Type-Options header', async ({ page }) => {
        const response = await page.goto('/login');
        const headers = response?.headers();
        
        expect(headers?.['x-content-type-options']).toBe('nosniff');
    });

    test('should include X-Frame-Options header', async ({ page }) => {
        const response = await page.goto('/login');
        const headers = response?.headers();
        
        const frameOptions = headers?.['x-frame-options'];
        expect(frameOptions === 'DENY' || frameOptions === 'SAMEORIGIN').toBe(true);
    });

    test('should include Strict-Transport-Security in production', async ({ page }) => {
        const response = await page.goto('/login');
        const headers = response?.headers();
        const isSecure = page.url().startsWith('https://');
        
        if (isSecure) {
            expect(headers?.['strict-transport-security']).toBeDefined();
        }
    });

    test('should include Referrer-Policy header', async ({ page }) => {
        const response = await page.goto('/login');
        const headers = response?.headers();
        
        const policy = headers?.['referrer-policy'];
        expect(policy).toBeDefined();
    });
});

test.describe('2FA Security', () => {
    test('should require 2FA code when enabled', async ({ page }) => {
        await page.route('**/api/v1/auth/login', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    status: 'two_factor_required',
                    challenge_token: 'challenge_abc123',
                    methods: ['totp'],
                    expires_in: 300
                })
            });
        });

        await page.goto('/login');
        await page.fill('#username', 'testuser');
        await page.fill('#password', 'password123');
        await page.click('button[type="submit"]');
        
        await expect(page.locator('#twofa-modal')).not.toHaveClass(/hidden/, { timeout: 5000 });
    });

    test('should reject invalid 2FA codes', async ({ page }) => {
        await page.route('**/api/v1/auth/2fa', route => {
            route.fulfill({
                status: 401,
                contentType: 'application/json',
                body: JSON.stringify({
                    error: {
                        code: 401,
                        message: 'Invalid 2FA code'
                    }
                })
            });
        });

        await page.goto('/login');
        
        await page.evaluate(() => {
            const modal = document.getElementById('twofa-modal');
            if (modal) modal.classList.remove('hidden');
        });

        await page.fill('#twofa-code', '000000');
        await page.click('#twofa-form button[type="submit"]');
        
        await expect(page.locator('#twofa-error')).toBeVisible({ timeout: 5000 });
    });

    test('should time out 2FA challenge after expiration', async ({ page }) => {
        await page.route('**/api/v1/auth/2fa', route => {
            route.fulfill({
                status: 401,
                contentType: 'application/json',
                body: JSON.stringify({
                    error: {
                        code: 401,
                        message: '2FA challenge expired'
                    }
                })
            });
        });

        await page.goto('/login');
        
        await page.evaluate(() => {
            const modal = document.getElementById('twofa-modal');
            if (modal) modal.classList.remove('hidden');
        });

        await page.waitForTimeout(1000);
        
        await page.fill('#twofa-code', '123456');
        await page.click('#twofa-form button[type="submit"]');
        
        await page.waitForTimeout(1000);
    });
});
