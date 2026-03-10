const { request } = require('@playwright/test');

const defaultPort = process.env.START_SERVER
    ? (process.env.PLAYWRIGHT_TEST_PORT || '5410')
    : (process.env.PLAYWRIGHT_TEST_PORT || '5000');
const APP_ORIGIN = process.env.TEST_BASE_URL || `http://127.0.0.1:${defaultPort}`;

const DEFAULT_USER = {
    id: 'pw-user',
    username: 'playwright',
    email: 'playwright@example.com',
    status: 'online',
    avatar_url: null,
};

function buildFixtures(overrides = {}) {
    const user = { ...DEFAULT_USER, ...(overrides.user || {}) };
    const servers = overrides.servers ?? [
        { id: 'server-1', name: 'Playwright HQ', owner_id: user.id },
    ];
    const dmChannels = overrides.dmChannels ?? [];
    const channelsByServer = overrides.channelsByServer ?? {
        'server-1': [
            { id: 'channel-1', server_id: 'server-1', name: 'general', channel_type: 'text' },
        ],
    };
    const membersByServer = overrides.membersByServer ?? {
        'server-1': [
            { id: user.id, user_id: user.id, username: user.username, roles: [], presence: { status: 'online' } },
            { id: 'friend-1', user_id: 'friend-1', username: 'teammate', roles: [], presence: { status: 'idle' } },
        ],
    };

    return {
        user,
        servers,
        channelsByServer,
        channelsById: overrides.channelsById ?? [...Object.values(channelsByServer).flat(), ...dmChannels].reduce((acc, channel) => {
            acc[channel.id] = channel;
            return acc;
        }, {}),
        membersByServer,
        rolesByServer: overrides.rolesByServer ?? { 'server-1': [] },
        permissionsByServer: overrides.permissionsByServer ?? { 'server-1': {} },
        messagesByChannel: overrides.messagesByChannel ?? { 'channel-1': [] },
        relationships: overrides.relationships ?? [],
        dmChannels,
        settings: overrides.settings ?? {},
        messagingSettings: overrides.messagingSettings ?? {
            read_receipts_enabled: true,
            typing_indicators_enabled: true,
            compact_messages_enabled: false,
        },
        features: overrides.features ?? { tier_limits: { max_file_size_mb: 10 } },
        sessions: overrides.sessions ?? [
            {
                id: 'session-current',
                current: true,
                user_agent: 'Playwright Chromium',
                created_at: '2026-03-07T10:00:00Z',
                last_active_at: '2026-03-07T10:05:00Z',
            },
        ],
        twoFactorStatus: overrides.twoFactorStatus ?? { enabled: false },
        capabilities: overrides.capabilities ?? {
            version: 'playwright',
            features: [],
            avatars: {
                default_colors: ['#e94560', '#4ade80', '#fbbf24', '#60a5fa', '#a78bfa', '#f472b6'],
            },
        },
    };
}

async function seedLocalStorage(page, entries = {}) {
    await page.addInitScript((values) => {
        Object.entries(values).forEach(([key, value]) => {
            window.localStorage.setItem(key, String(value));
        });
    }, entries);
}

async function disableLiveWebSocket(page) {
    await page.addInitScript(() => {
        class MockWebSocket {
            static CONNECTING = 0;
            static OPEN = 1;
            static CLOSING = 2;
            static CLOSED = 3;

            constructor(url) {
                this.url = url;
                this.readyState = MockWebSocket.CLOSED;
            }

            addEventListener() {}
            removeEventListener() {}
            send() {}
            close() {
                this.readyState = MockWebSocket.CLOSED;
            }
        }

        Object.defineProperty(window, 'WebSocket', {
            configurable: true,
            writable: true,
            value: MockWebSocket,
        });
    });
}

async function mockPlexiApi(page, overrides = {}) {
    const fixtures = buildFixtures(overrides);
    const relationshipsDelayMs = Number(overrides.relationshipsDelayMs || 0);
    await disableLiveWebSocket(page);
    page.__plexiApiMocked = true;
    const browserContext = page.context();

    await browserContext.route('**/*', async route => {
        const request = route.request();
        if (!request.url().startsWith('https://example.com/')) {
            return route.continue();
        }

        const method = request.method();
        const url = new URL(request.url());
        const apiPath = url.pathname.replace(/^\/api\/v1/, '');

        const fulfillJson = (body, status = 200) => route.fulfill({
            status,
            contentType: 'application/json',
            body: JSON.stringify(body),
        });

        if (url.pathname === '/api/v1/version/negotiate' && method === 'POST') {
            return fulfillJson({ compatible: true, server_version: 'playwright' });
        }

        if (apiPath === '/auth/login' && method === 'POST') {
            return fulfillJson({
                token: 'playwright-session-token-12345',
                user: fixtures.user,
            });
        }

        if (apiPath === '/users/@me' && method === 'GET') return fulfillJson(fixtures.user);
        if (apiPath === '/users/@me/features' && method === 'GET') return fulfillJson(fixtures.features);
        const userPresenceMatch = apiPath.match(/^\/users\/([^/]+)\/presence$/);
        if (userPresenceMatch && method === 'GET') {
            return fulfillJson({ status: 'online' });
        }
        const userMatch = apiPath.match(/^\/users\/([^/]+)$/);
        if (userMatch && method === 'GET') {
            const userId = decodeURIComponent(userMatch[1]);
            if (String(userId) === String(fixtures.user.id)) {
                return fulfillJson(fixtures.user);
            }
            return fulfillJson({ id: userId, username: userId, avatar_url: null, status: 'online' });
        }
        if (apiPath === '/users/@me/settings' && method === 'GET') return fulfillJson({ settings: fixtures.settings });
        if (apiPath === '/users/@me/settings/bulk' && method === 'PUT') return fulfillJson({ success: true });
        if (/^\/users\/@me\/settings\//.test(apiPath) && ['PUT', 'DELETE'].includes(method)) return fulfillJson({ success: true });
        if (apiPath === '/users/@me/messaging-settings' && method === 'GET') return fulfillJson(fixtures.messagingSettings);
        if (apiPath === '/users/@me/messaging-settings' && method === 'PATCH') return fulfillJson({ success: true });
        if (apiPath === '/users/@me/channels' && method === 'GET') return fulfillJson(fixtures.dmChannels);
        if (apiPath === '/users/@me/channels' && method === 'POST') {
            const body = request.postDataJSON ? request.postDataJSON() : {};
            const recipientId = String(body?.recipient_id || '');
            const dmChannel = fixtures.dmChannels.find(channel => String(channel.recipient_id) === recipientId);
            if (dmChannel) return fulfillJson(dmChannel);
            return fulfillJson({ error: { message: 'DM channel not found' } }, 404);
        }
        if (apiPath === '/relationships/@me' && method === 'GET') {
            if (relationshipsDelayMs > 0) {
                await new Promise(resolve => setTimeout(resolve, relationshipsDelayMs));
            }
            return fulfillJson(fixtures.relationships);
        }
        if (apiPath === '/auth/2fa/status' && method === 'GET') return fulfillJson(fixtures.twoFactorStatus);
        if (apiPath === '/auth/sessions' && method === 'GET') return fulfillJson(fixtures.sessions);
        if (/^\/auth\/sessions\//.test(apiPath) && method === 'DELETE') return fulfillJson({ success: true });
        if (apiPath === '/servers' && method === 'GET') return fulfillJson(fixtures.servers);
        if (apiPath === '/health' && method === 'GET') return fulfillJson({ status: 'ok' });
        if (apiPath === '/status' && method === 'GET') return fulfillJson({ status: 'ok' });
        if (apiPath === '/version' && method === 'GET') return fulfillJson({ version: 'playwright' });
        if (apiPath === '/capabilities' && method === 'GET') return fulfillJson(fixtures.capabilities);
        if (apiPath === '/channels/ack/bulk' && method === 'POST') return fulfillJson({ success: true });

        const serverChannelsMatch = apiPath.match(/^\/servers\/([^/]+)\/channels$/);
        if (serverChannelsMatch && method === 'GET') {
            const serverId = decodeURIComponent(serverChannelsMatch[1]);
            return fulfillJson(fixtures.channelsByServer[serverId] || []);
        }

        const membersMatch = apiPath.match(/^\/servers\/([^/]+)\/members$/);
        if (membersMatch && method === 'GET') {
            const serverId = decodeURIComponent(membersMatch[1]);
            return fulfillJson(fixtures.membersByServer[serverId] || []);
        }

        const permissionsMatch = apiPath.match(/^\/servers\/([^/]+)\/permissions$/);
        if (permissionsMatch && method === 'GET') {
            const serverId = decodeURIComponent(permissionsMatch[1]);
            return fulfillJson(fixtures.permissionsByServer[serverId] || {});
        }

        const rolesMatch = apiPath.match(/^\/servers\/([^/]+)\/roles$/);
        if (rolesMatch && method === 'GET') {
            const serverId = decodeURIComponent(rolesMatch[1]);
            return fulfillJson(fixtures.rolesByServer[serverId] || []);
        }

        const channelMatch = apiPath.match(/^\/channels\/([^/]+)$/);
        if (channelMatch && method === 'GET') {
            const channelId = decodeURIComponent(channelMatch[1]);
            return fulfillJson(fixtures.channelsById[channelId] || { error: { message: 'Channel not found' } }, fixtures.channelsById[channelId] ? 200 : 404);
        }

        const messagesMatch = apiPath.match(/^\/channels\/([^/]+)\/messages$/);
        if (messagesMatch && method === 'GET') {
            const channelId = decodeURIComponent(messagesMatch[1]);
            return fulfillJson(fixtures.messagesByChannel[channelId] || []);
        }

        return fulfillJson({ success: true });
    });

    return fixtures;
}

async function authenticateWithMocks(page, options = {}) {
    if (options.localStorage) {
        await seedLocalStorage(page, options.localStorage);
    }

    const fixtures = await mockPlexiApi(page, options.api);
    const session = await createSession(page, options.session);
    return { fixtures, session };
}

/**
 * Create a logged-in Flask session for browser tests.
 *
 * By default this talks directly to the client-side `/session/login` route
 * after navigating to `/login`, which is more reliable across desktop and
 * mobile Playwright projects than driving the visible login form.
 */
async function createSession(page, overrides = {}) {
    const sessionPayload = {
        token: overrides.token || 'playwright-session-token-12345',
        user: overrides.user || { id: 'pw-user', username: 'playwright' },
        server_address: overrides.server_address || 'https://example.com',
    };

    if (!page.__plexiApiMocked) {
        await mockPlexiApi(page, { user: sessionPayload.user });
    }

    await page.goto('/login');

    if (overrides.useLoginUi) {
        const serverAddress = page.locator('#server-address');
        if (await serverAddress.count()) {
            await serverAddress.evaluate((element, value) => {
                element.value = value;
            }, sessionPayload.server_address);
        }

        await page.locator('#username').fill(sessionPayload.user.username || 'playwright');
        await page.locator('#password').fill(overrides.password || 'playwright-password');

        const sessionRequestPromise = page.waitForRequest(request => (
            request.url() === `${APP_ORIGIN}/session/login`
            && request.method() === 'POST'
        ));
        const sessionResponsePromise = page.waitForResponse(response => (
            response.url() === `${APP_ORIGIN}/session/login`
            && response.request().method() === 'POST'
        ));

        await page.locator('#login-form button[type="submit"]').click();

        const sessionRequest = await sessionRequestPromise;
        const sessionResponse = await sessionResponsePromise;
        const sessionStatus = sessionResponse.status();

        if (sessionStatus !== 200) {
            let responseBody = { success: false };
            try {
                responseBody = await sessionResponse.json();
            } catch (error) {
                responseBody = { success: false, error: error.message };
            }

            return {
                status: sessionStatus,
                body: responseBody,
                requestHeaders: await sessionRequest.headers(),
            };
        }

        try {
            await page.waitForURL(/\/app(?:\/friends)?$/, { timeout: 10000 });
        } catch (error) {
            return {
                status: sessionStatus,
                body: { success: false },
                redirectFailed: true,
                currentUrl: page.url(),
                errorMessage: await page.locator('#error-message').textContent(),
                requestHeaders: await sessionRequest.headers(),
                waitError: error.message,
            };
        }

        return {
            status: sessionStatus,
            body: { success: true },
        };
    }

    const apiContext = await request.newContext({
        baseURL: APP_ORIGIN,
        extraHTTPHeaders: {
            Origin: APP_ORIGIN,
            Referer: `${APP_ORIGIN}/login`,
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
        },
    });

    try {
        const response = await apiContext.post('/session/login', {
            data: sessionPayload,
        });

        let body = { success: false };
        try {
            body = await response.json();
        } catch (error) {
            body = { success: false, error: error.message };
        }

        if (response.status() === 200) {
            const storageState = await apiContext.storageState();
            if (storageState.cookies.length) {
                await page.context().addCookies(storageState.cookies);
            }
        }

        return {
            status: response.status(),
            body,
        };
    } finally {
        await apiContext.dispose();
    }
}

async function logoutSession(page) {
    return page.evaluate(async () => {
        const response = await fetch('/session/logout', {
            method: 'POST',
            credentials: 'same-origin',
        });

        return {
            status: response.status,
            body: await response.json(),
        };
    });
}

module.exports = {
    APP_ORIGIN,
    createSession,
    logoutSession,
    seedLocalStorage,
    mockPlexiApi,
    authenticateWithMocks,
};