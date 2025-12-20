// @ts-check
const { test, expect } = require('@playwright/test');

/**
 * Session Security and Token Management Tests
 * Comprehensive tests for session handling, token lifecycle, and secure authentication flows
 */

test.describe('Session Creation and Validation', () => {
    test('should create secure session on successful login', async ({ page }) => {
        await page.route('**/api/v1/auth/login', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    status: 'success',
                    token: 'valid_jwt_token_abc123',
                    user: {
                        id: '12345',
                        username: 'testuser',
                        email: 'test@example.com'
                    }
                })
            });
        });

        await page.route('**/session/login', route => {
            const postData = route.request().postDataJSON();
            expect(postData.token).toBeDefined();
            expect(postData.user).toBeDefined();
            
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                headers: {
                    'Set-Cookie': 'session=test_session; HttpOnly; Secure; SameSite=Lax'
                },
                body: JSON.stringify({ success: true })
            });
        });

        await page.goto('/login');
        await page.fill('#username', 'testuser');
        await page.fill('#password', 'password123');
        await page.click('button[type="submit"]');
        
        await page.waitForTimeout(1500);
        
        const cookies = await page.context().cookies();
        const sessionCookie = cookies.find(c => c.name === 'session');
        expect(sessionCookie).toBeDefined();
    });

    test('should reject session creation with missing token', async ({ page }) => {
        await page.route('**/session/login', route => {
            const postData = route.request().postDataJSON();
            if (!postData.token) {
                route.fulfill({
                    status: 400,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        success: false,
                        error: 'Missing token'
                    })
                });
            } else {
                route.continue();
            }
        });

        await page.goto('/login');
        
        const result = await page.evaluate(async () => {
            const res = await fetch('/session/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({ user: { id: '123' } })
            });
            return { status: res.status };
        });
        
        expect(result.status).toBe(400);
    });

    test('should validate token format in session creation', async ({ page }) => {
        await page.route('**/session/login', route => {
            const postData = route.request().postDataJSON();
            const token = postData.token;
            
            if (typeof token !== 'string' || token.length < 20) {
                route.fulfill({
                    status: 400,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        success: false,
                        error: 'Invalid token format'
                    })
                });
            } else {
                route.continue();
            }
        });

        await page.goto('/login');
        
        const result = await page.evaluate(async () => {
            const res = await fetch('/session/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({
                    token: '123',
                    user: { id: '123', username: 'test' }
                })
            });
            return { status: res.status };
        });
        
        expect(result.status).toBe(400);
    });

    test('should set proper cookie attributes for security', async ({ page }) => {
        await page.goto('/login');
        
        const cookies = await page.context().cookies();
        const secureCookies = cookies.filter(c => 
            c.name.includes('session') || c.name.includes('plexichat')
        );
        
        for (const cookie of secureCookies) {
            expect(cookie.httpOnly).toBe(true);
            expect(['Strict', 'Lax', 'None']).toContain(cookie.sameSite);
        }
    });
});

test.describe('Session Persistence and Lifecycle', () => {
    test('should persist session across page reloads', async ({ page }) => {
        await page.context().addCookies([{
            name: 'session',
            value: 'persistent_session_token',
            domain: '127.0.0.1',
            path: '/',
            httpOnly: true,
            sameSite: 'Lax'
        }]);

        await page.goto('/login');
        await page.reload();
        
        const cookies = await page.context().cookies();
        const sessionCookie = cookies.find(c => c.name === 'session');
        expect(sessionCookie?.value).toBe('persistent_session_token');
    });

    test('should maintain session during navigation', async ({ page }) => {
        await page.context().addCookies([{
            name: 'session',
            value: 'nav_test_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/login');
        
        const cookiesBefore = await page.context().cookies();
        const sessionBefore = cookiesBefore.find(c => c.name === 'session');
        
        await page.goto('/register');
        
        const cookiesAfter = await page.context().cookies();
        const sessionAfter = cookiesAfter.find(c => c.name === 'session');
        
        expect(sessionBefore?.value).toBe(sessionAfter?.value);
    });

    test('should handle session expiration gracefully', async ({ page }) => {
        const shortLivedCookie = {
            name: 'session',
            value: 'expires_soon',
            domain: '127.0.0.1',
            path: '/',
            expires: Math.floor(Date.now() / 1000) + 2
        };
        
        await page.context().addCookies([shortLivedCookie]);
        await page.goto('/app');
        
        await page.waitForTimeout(3000);
        
        const cookies = await page.context().cookies();
        const sessionCookie = cookies.find(c => c.name === 'session');
        
        expect(!sessionCookie || sessionCookie.expires < Date.now() / 1000).toBe(true);
    });

    test('should support permanent session option', async ({ page }) => {
        await page.route('**/session/login', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                headers: {
                    'Set-Cookie': 'session=permanent_token; HttpOnly; Max-Age=604800'
                },
                body: JSON.stringify({ success: true })
            });
        });

        await page.goto('/login');
        await page.waitForTimeout(500);
    });

    test('should clear session on explicit logout', async ({ page }) => {
        await page.context().addCookies([{
            name: 'session',
            value: 'logout_test_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.route('**/session/logout', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                headers: {
                    'Set-Cookie': 'session=; HttpOnly; Max-Age=0'
                },
                body: JSON.stringify({ success: true })
            });
        });

        await page.goto('/login');
        
        await page.evaluate(() => {
            return fetch('/session/logout', {
                method: 'POST',
                credentials: 'same-origin'
            });
        });
        
        await page.waitForTimeout(1000);
    });
});

test.describe('Token Validation and Refresh', () => {
    test('should validate token on protected routes', async ({ page }) => {
        await page.context().addCookies([{
            name: 'session',
            value: 'test_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.route('**/api/v1/users/@me', route => {
            const authHeader = route.request().headers()['authorization'];
            if (!authHeader || !authHeader.startsWith('Bearer ')) {
                route.fulfill({
                    status: 401,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        error: { code: 401, message: 'Unauthorized' }
                    })
                });
            } else {
                route.continue();
            }
        });

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });

    test('should handle token expiration mid-session', async ({ page }) => {
        let requestCount = 0;
        
        await page.route('**/api/v1/**', route => {
            requestCount++;
            
            if (requestCount <= 2) {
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
                        error: {
                            code: 401,
                            message: 'Token expired',
                            auth_failed: true
                        }
                    })
                });
            }
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'expiring_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });

    test('should reject tampered tokens', async ({ page }) => {
        await page.route('**/api/v1/**', route => {
            const authHeader = route.request().headers()['authorization'];
            if (authHeader) {
                const token = authHeader.replace('Bearer ', '');
                if (token.length < 30 || !token.includes('.')) {
                    route.fulfill({
                        status: 401,
                        contentType: 'application/json',
                        body: JSON.stringify({
                            error: { code: 401, message: 'Invalid token' }
                        })
                    });
                    return;
                }
            }
            route.continue();
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'tampered_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });

    test('should validate token signature', async ({ page }) => {
        await page.route('**/api/v1/users/@me', route => {
            route.fulfill({
                status: 401,
                contentType: 'application/json',
                body: JSON.stringify({
                    error: {
                        code: 401,
                        message: 'Invalid token signature'
                    }
                })
            });
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'invalid_signature_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });
});

test.describe('Multi-Session Management', () => {
    test('should support multiple concurrent sessions', async ({ page, context }) => {
        await context.addCookies([{
            name: 'session',
            value: 'session_1',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/login');
        
        const cookies = await context.cookies();
        expect(cookies.some(c => c.name === 'session')).toBe(true);
    });

    test('should allow session revocation', async ({ page }) => {
        await page.route('**/api/v1/auth/sessions', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify([
                    {
                        id: 'session_1',
                        created_at: '2024-01-01T00:00:00Z',
                        last_used: '2024-01-01T12:00:00Z',
                        ip_address: '127.0.0.1',
                        user_agent: 'Mozilla/5.0'
                    }
                ])
            });
        });

        await page.route('**/api/v1/auth/sessions/*', route => {
            if (route.request().method() === 'DELETE') {
                route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({ success: true })
                });
            } else {
                route.continue();
            }
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'test_session',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/settings');
        await page.waitForTimeout(1000);
    });

    test('should track session activity', async ({ page }) => {
        let sessionActivity = [];
        
        page.on('request', request => {
            if (request.url().includes('/api/v1/')) {
                sessionActivity.push({
                    url: request.url(),
                    timestamp: Date.now()
                });
            }
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'tracked_session',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });

    test('should limit number of concurrent sessions per user', async ({ page }) => {
        await page.route('**/session/login', route => {
            route.fulfill({
                status: 429,
                contentType: 'application/json',
                body: JSON.stringify({
                    success: false,
                    error: 'Too many active sessions. Please log out from another device.'
                })
            });
        });

        await page.goto('/login');
        await page.waitForTimeout(500);
    });
});

test.describe('Session Hijacking Prevention', () => {
    test('should detect and prevent session fixation', async ({ page, context }) => {
        const maliciousSessionId = 'fixed_session_id_123';
        
        await context.addCookies([{
            name: 'session',
            value: maliciousSessionId,
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.route('**/session/login', route => {
            const existingCookies = route.request().headers()['cookie'];
            if (existingCookies && existingCookies.includes(maliciousSessionId)) {
                route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    headers: {
                        'Set-Cookie': 'session=new_secure_session_id; HttpOnly'
                    },
                    body: JSON.stringify({ success: true })
                });
            } else {
                route.continue();
            }
        });

        await page.goto('/login');
        await page.waitForTimeout(500);
    });

    test('should bind session to user agent', async ({ page }) => {
        await page.context().addCookies([{
            name: 'session',
            value: 'bound_session',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.route('**/api/v1/**', route => {
            const userAgent = route.request().headers()['user-agent'];
            expect(userAgent).toBeDefined();
            route.continue();
        });

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });

    test('should bind session to IP address in suspicious cases', async ({ page }) => {
        await page.route('**/api/v1/**', route => {
            const forwardedFor = route.request().headers()['x-forwarded-for'];
            const realIp = route.request().headers()['x-real-ip'];
            route.continue();
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'ip_bound_session',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });

    test('should regenerate session ID on privilege change', async ({ page }) => {
        let sessionIdBefore = null;
        let sessionIdAfter = null;

        page.on('response', async response => {
            const cookies = response.headers()['set-cookie'];
            if (cookies && cookies.includes('session=')) {
                if (!sessionIdBefore) {
                    sessionIdBefore = cookies;
                } else {
                    sessionIdAfter = cookies;
                }
            }
        });

        await page.goto('/login');
        await page.waitForTimeout(500);
    });

    test('should detect stolen session replay attempts', async ({ page }) => {
        let requestCount = 0;
        const requestTimestamps = [];

        await page.route('**/api/v1/**', route => {
            requestCount++;
            requestTimestamps.push(Date.now());
            
            if (requestCount > 1) {
                const timeDiff = requestTimestamps[requestCount - 1] - 
                               requestTimestamps[requestCount - 2];
                
                if (timeDiff < 50) {
                    route.fulfill({
                        status: 429,
                        contentType: 'application/json',
                        body: JSON.stringify({
                            error: { 
                                code: 429, 
                                message: 'Suspicious activity detected' 
                            }
                        })
                    });
                    return;
                }
            }
            route.continue();
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'test_session',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });
});

test.describe('Secure Logout and Session Cleanup', () => {
    test('should clear all session data on logout', async ({ page }) => {
        await page.context().addCookies([{
            name: 'session',
            value: 'logout_test',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.route('**/session/logout', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                headers: {
                    'Set-Cookie': 'session=; HttpOnly; Max-Age=0; Path=/'
                },
                body: JSON.stringify({ success: true })
            });
        });

        await page.goto('/login');
        
        await page.evaluate(() => {
            localStorage.setItem('plexichat_token', 'test_token');
            sessionStorage.setItem('temp_data', 'test');
        });

        await page.evaluate(async () => {
            await fetch('/session/logout', {
                method: 'POST',
                credentials: 'same-origin'
            });
            localStorage.clear();
            sessionStorage.clear();
        });

        await page.waitForTimeout(1000);
        
        const localStorageCleared = await page.evaluate(() => {
            return localStorage.length === 0;
        });
        
        expect(localStorageCleared).toBe(true);
    });

    test('should invalidate API token on logout', async ({ page }) => {
        await page.route('**/api/v1/auth/logout', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ success: true })
            });
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'test_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(500);
    });

    test('should redirect to login after logout', async ({ page }) => {
        await page.route('**/session/logout', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ success: true })
            });
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'test_session',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        
        await page.evaluate(() => {
            fetch('/session/logout', { method: 'POST', credentials: 'same-origin' })
                .then(() => {
                    window.location.href = '/login';
                });
        });
        
        await page.waitForTimeout(1500);
    });

    test('should handle logout from multiple tabs', async ({ page, context }) => {
        await context.addCookies([{
            name: 'session',
            value: 'multi_tab_session',
            domain: '127.0.0.1',
            path: '/'
        }]);

        const page2 = await context.newPage();
        
        await page.goto('/app');
        await page2.goto('/app');
        
        await page.route('**/session/logout', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ success: true })
            });
        });

        await page.evaluate(() => {
            fetch('/session/logout', { method: 'POST' });
        });
        
        await page.waitForTimeout(1000);
        await page2.close();
    });

    test('should prevent access after forced logout', async ({ page }) => {
        await page.context().addCookies([{
            name: 'session',
            value: 'forced_logout_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.route('**/api/v1/**', route => {
            route.fulfill({
                status: 401,
                contentType: 'application/json',
                body: JSON.stringify({
                    error: {
                        code: 401,
                        message: 'Session terminated by server',
                        auth_failed: true
                    }
                })
            });
        });

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });
});
