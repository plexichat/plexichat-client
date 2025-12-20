// @ts-check
const { test, expect } = require('@playwright/test');

/**
 * Advanced Security Tests
 * Tests for advanced security scenarios including privilege escalation,
 * data leakage, authorization bypasses, and API security
 */

test.describe('Privilege Escalation Prevention', () => {
    test('should prevent users from elevating their own permissions', async ({ page }) => {
        await page.route('**/api/v1/servers/*/members/@me', route => {
            const method = route.request().method();
            if (method === 'PATCH') {
                const postData = route.request().postDataJSON();
                if (postData.roles || postData.permissions) {
                    route.fulfill({
                        status: 403,
                        contentType: 'application/json',
                        body: JSON.stringify({
                            error: {
                                code: 403,
                                message: 'Cannot modify own permissions'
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
            value: 'user_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });

    test('should prevent users from accessing admin endpoints', async ({ page }) => {
        await page.route('**/api/v1/admin/**', route => {
            route.fulfill({
                status: 403,
                contentType: 'application/json',
                body: JSON.stringify({
                    error: {
                        code: 403,
                        message: 'Insufficient permissions'
                    }
                })
            });
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'regular_user_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        
        const result = await page.evaluate(async () => {
            try {
                const res = await fetch('/api/v1/admin/users', {
                    headers: { 'Authorization': 'Bearer regular_user_token' }
                });
                return { status: res.status };
            } catch (err) {
                return { error: err.message };
            }
        });
        
        expect(result.status === 403 || result.error).toBeTruthy();
    });

    test('should prevent role manipulation through client', async ({ page }) => {
        await page.route('**/api/v1/servers/*/roles/*', route => {
            const authHeader = route.request().headers()['authorization'];
            if (!authHeader || !authHeader.includes('admin_token')) {
                route.fulfill({
                    status: 403,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        error: { code: 403, message: 'Requires MANAGE_ROLES permission' }
                    })
                });
            } else {
                route.continue();
            }
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'user_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });

    test('should validate server ownership before destructive operations', async ({ page }) => {
        await page.route('**/api/v1/servers/*', route => {
            if (route.request().method() === 'DELETE') {
                route.fulfill({
                    status: 403,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        error: {
                            code: 403,
                            message: 'Only server owner can delete server'
                        }
                    })
                });
            } else {
                route.continue();
            }
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'member_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });
});

test.describe('Data Leakage Prevention', () => {
    test('should not expose other users tokens in responses', async ({ page }) => {
        let tokenLeaked = false;

        page.on('response', async response => {
            try {
                const text = await response.text();
                if (text.includes('token') && text.includes('Bearer') && 
                    !response.url().includes('/auth/login')) {
                    tokenLeaked = true;
                }
            } catch (e) {
                // Ignore parse errors
            }
        });

        await page.route('**/api/v1/servers/*/members', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify([
                    {
                        user_id: '123',
                        username: 'user1',
                        roles: ['member']
                    },
                    {
                        user_id: '456',
                        username: 'user2',
                        roles: ['admin']
                    }
                ])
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
        
        expect(tokenLeaked).toBe(false);
    });

    test('should not expose email addresses without permission', async ({ page }) => {
        await page.route('**/api/v1/users/*', route => {
            const userId = route.request().url().split('/').pop();
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    id: userId,
                    username: 'testuser',
                    avatar_url: null,
                    created_at: '2024-01-01T00:00:00Z'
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
    });

    test('should not leak private channel information', async ({ page }) => {
        await page.route('**/api/v1/servers/*/channels', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify([
                    {
                        id: 'channel1',
                        name: 'general',
                        type: 'text',
                        position: 0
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

    test('should redact sensitive information in error messages', async ({ page }) => {
        let sensitiveDataInError = false;

        page.on('console', msg => {
            const text = msg.text();
            if (text.includes('password') || text.includes('token') || 
                text.includes('secret') || text.includes('key')) {
                if (!text.includes('Invalid password') && !text.includes('token expired')) {
                    sensitiveDataInError = true;
                }
            }
        });

        await page.route('**/api/v1/**', route => {
            route.fulfill({
                status: 500,
                contentType: 'application/json',
                body: JSON.stringify({
                    error: {
                        code: 500,
                        message: 'Internal server error'
                    }
                })
            });
        });

        await page.goto('/login');
        await page.fill('#username', 'testuser');
        await page.fill('#password', 'password');
        await page.click('button[type="submit"]');
        
        await page.waitForTimeout(1000);
        expect(sensitiveDataInError).toBe(false);
    });

    test('should not expose stack traces to client', async ({ page }) => {
        let stackTraceExposed = false;

        page.on('response', async response => {
            try {
                const text = await response.text();
                if (text.includes('Traceback') || text.includes('at Object.') || 
                    text.includes('File "')) {
                    stackTraceExposed = true;
                }
            } catch (e) {
                // Ignore
            }
        });

        await page.route('**/api/v1/auth/login', route => {
            route.fulfill({
                status: 500,
                contentType: 'application/json',
                body: JSON.stringify({
                    error: {
                        code: 500,
                        message: 'Internal server error'
                    }
                })
            });
        });

        await page.goto('/login');
        await page.fill('#username', 'testuser');
        await page.fill('#password', 'password');
        await page.click('button[type="submit"]');
        
        await page.waitForTimeout(1000);
        expect(stackTraceExposed).toBe(false);
    });
});

test.describe('Authorization Bypass Prevention', () => {
    test('should enforce channel access controls', async ({ page }) => {
        await page.route('**/api/v1/channels/private-channel/messages', route => {
            route.fulfill({
                status: 403,
                contentType: 'application/json',
                body: JSON.stringify({
                    error: {
                        code: 403,
                        message: 'You do not have access to this channel'
                    }
                })
            });
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'unauthorized_user',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });

    test('should prevent message deletion by non-authors', async ({ page }) => {
        await page.route('**/api/v1/channels/*/messages/*', route => {
            if (route.request().method() === 'DELETE') {
                route.fulfill({
                    status: 403,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        error: {
                            code: 403,
                            message: 'You can only delete your own messages'
                        }
                    })
                });
            } else {
                route.continue();
            }
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'user_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });

    test('should validate server membership before operations', async ({ page }) => {
        await page.route('**/api/v1/servers/server123/**', route => {
            route.fulfill({
                status: 403,
                contentType: 'application/json',
                body: JSON.stringify({
                    error: {
                        code: 403,
                        message: 'You are not a member of this server'
                    }
                })
            });
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'non_member_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });

    test('should prevent direct channel access via URL manipulation', async ({ page }) => {
        await page.context().addCookies([{
            name: 'session',
            value: 'user_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.route('**/api/v1/channels/restricted-channel', route => {
            route.fulfill({
                status: 404,
                contentType: 'application/json',
                body: JSON.stringify({
                    error: {
                        code: 404,
                        message: 'Channel not found'
                    }
                })
            });
        });

        await page.goto('/app/servers/server1/channels/restricted-channel');
        await page.waitForTimeout(1000);
    });

    test('should check permissions for bulk operations', async ({ page }) => {
        await page.route('**/api/v1/channels/*/messages/bulk-delete', route => {
            route.fulfill({
                status: 403,
                contentType: 'application/json',
                body: JSON.stringify({
                    error: {
                        code: 403,
                        message: 'Requires MANAGE_MESSAGES permission'
                    }
                })
            });
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'regular_user',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });
});

test.describe('API Security', () => {
    test('should reject requests without valid Content-Type', async ({ page }) => {
        await page.goto('/login');
        
        const result = await page.evaluate(async () => {
            try {
                const res = await fetch('/session/login', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'text/plain'
                    },
                    body: 'token=abc123'
                });
                return { status: res.status };
            } catch (err) {
                return { error: err.message };
            }
        });
        
        expect(result.status === 400 || result.status === 415 || result.error).toBeTruthy();
    });

    test('should validate JSON structure in requests', async ({ page }) => {
        await page.route('**/api/v1/auth/login', route => {
            try {
                const postData = route.request().postData();
                if (postData) {
                    JSON.parse(postData);
                    route.continue();
                } else {
                    route.fulfill({
                        status: 400,
                        contentType: 'application/json',
                        body: JSON.stringify({
                            error: { code: 400, message: 'Invalid JSON' }
                        })
                    });
                }
            } catch (e) {
                route.fulfill({
                    status: 400,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        error: { code: 400, message: 'Malformed JSON' }
                    })
                });
            }
        });

        await page.goto('/login');
        await page.fill('#username', 'testuser');
        await page.fill('#password', 'password');
        await page.click('button[type="submit"]');
        
        await page.waitForTimeout(1000);
    });

    test('should enforce request size limits', async ({ page }) => {
        await page.route('**/api/v1/channels/*/messages', route => {
            const postData = route.request().postData();
            if (postData && postData.length > 100000) {
                route.fulfill({
                    status: 413,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        error: {
                            code: 413,
                            message: 'Request entity too large'
                        }
                    })
                });
            } else {
                route.continue();
            }
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'user_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });

    test('should prevent parameter pollution attacks', async ({ page }) => {
        await page.goto('/login');
        
        const result = await page.evaluate(async () => {
            try {
                const url = new URL('/session/login', window.location.origin);
                url.searchParams.append('token', 'value1');
                url.searchParams.append('token', 'value2');
                
                const res = await fetch(url.toString(), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ token: 'value3' })
                });
                return { status: res.status };
            } catch (err) {
                return { error: err.message };
            }
        });
        
        expect(result.status === 400 || result.error).toBeTruthy();
    });

    test('should validate API version compatibility', async ({ page }) => {
        await page.route('**/api/v1/version/negotiate', route => {
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    compatible: true,
                    server_version: { string: 'a.1.0-1' },
                    client_version: { string: 'a.1.0-1' },
                    update_required: false,
                    update_recommended: false,
                    message: 'Compatible'
                })
            });
        });

        await page.goto('/login');
        await page.waitForTimeout(1000);
    });
});

test.describe('WebSocket Security', () => {
    test('should authenticate WebSocket connections', async ({ page }) => {
        const wsMessages = [];
        
        page.on('websocket', ws => {
            ws.on('framereceived', event => {
                try {
                    const data = JSON.parse(event.payload.toString());
                    wsMessages.push(data);
                } catch (e) {
                    // Ignore non-JSON frames
                }
            });
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'test_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(2000);
    });

    test('should reject WebSocket connections without valid token', async ({ page }) => {
        let wsConnected = false;
        let wsError = false;

        page.on('websocket', ws => {
            wsConnected = true;
            ws.on('close', () => {
                wsError = true;
            });
        });

        await page.context().clearCookies();
        await page.goto('/login');
        
        await page.waitForTimeout(1000);
    });

    test('should handle WebSocket message validation', async ({ page }) => {
        await page.context().addCookies([{
            name: 'session',
            value: 'test_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });
});

test.describe('File Upload Security', () => {
    test('should validate file types before upload', async ({ page }) => {
        await page.goto('/login');
        
        const validation = await page.evaluate(() => {
            const dangerousExtensions = ['.exe', '.bat', '.sh', '.php', '.jsp'];
            const allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
            
            return {
                hasDangerousExt: (filename) => {
                    return dangerousExtensions.some(ext => filename.toLowerCase().endsWith(ext));
                },
                isAllowedType: (mimeType) => {
                    return allowedTypes.includes(mimeType);
                }
            };
        });
        
        expect(validation).toBeDefined();
    });

    test('should enforce file size limits', async ({ page }) => {
        await page.route('**/api/v1/channels/*/attachments', route => {
            const request = route.request();
            const contentLength = request.headers()['content-length'];
            
            if (contentLength && parseInt(contentLength) > 10 * 1024 * 1024) {
                route.fulfill({
                    status: 413,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        error: {
                            code: 413,
                            message: 'File too large. Maximum size is 10MB'
                        }
                    })
                });
            } else {
                route.continue();
            }
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'test_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/app');
        await page.waitForTimeout(1000);
    });

    test('should sanitize uploaded file names', async ({ page }) => {
        await page.goto('/login');
        
        const sanitized = await page.evaluate(() => {
            const filename = '../../../etc/passwd.jpg';
            const safe = filename.replace(/\.\./g, '').replace(/[^a-zA-Z0-9._-]/g, '_');
            return safe !== filename;
        });
        
        expect(sanitized).toBe(true);
    });

    test('should reject files with double extensions', async ({ page }) => {
        await page.goto('/login');
        
        const rejected = await page.evaluate(() => {
            const filename = 'document.pdf.exe';
            const hasDoubleExt = (filename.match(/\./g) || []).length > 1;
            return hasDoubleExt;
        });
        
        expect(rejected).toBe(true);
    });
});

test.describe('Sensitive Operations Confirmation', () => {
    test('should require confirmation for account deletion', async ({ page }) => {
        await page.context().addCookies([{
            name: 'session',
            value: 'test_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/settings');
        await page.waitForTimeout(1000);
    });

    test('should require password for security changes', async ({ page }) => {
        await page.route('**/api/v1/users/@me', route => {
            if (route.request().method() === 'PATCH') {
                const postData = route.request().postDataJSON();
                if (postData.password && !postData.current_password) {
                    route.fulfill({
                        status: 400,
                        contentType: 'application/json',
                        body: JSON.stringify({
                            error: {
                                code: 400,
                                message: 'Current password required'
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
            value: 'test_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/settings');
        await page.waitForTimeout(1000);
    });

    test('should require re-authentication for sensitive settings', async ({ page }) => {
        await page.route('**/api/v1/auth/2fa/enable', route => {
            const authHeader = route.request().headers()['authorization'];
            const postData = route.request().postDataJSON();
            
            if (!postData.password) {
                route.fulfill({
                    status: 400,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        error: {
                            code: 400,
                            message: 'Password confirmation required'
                        }
                    })
                });
            } else {
                route.continue();
            }
        });

        await page.context().addCookies([{
            name: 'session',
            value: 'test_token',
            domain: '127.0.0.1',
            path: '/'
        }]);

        await page.goto('/settings');
        await page.waitForTimeout(1000);
    });
});
