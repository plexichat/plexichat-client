const { request } = require('@playwright/test');

const defaultPort = process.env.PLAYWRIGHT_TEST_PORT || '5173';
const APP_ORIGIN = process.env.TEST_BASE_URL || `http://127.0.0.1:${defaultPort}`;
const BACKEND_ORIGIN = process.env.BACKEND_TEST_BASE_URL
    || process.env.PLAYWRIGHT_BACKEND_URL
    || `http://127.0.0.1:${process.env.PLAYWRIGHT_BACKEND_PORT || '5411'}`;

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
        suiteApps: overrides.suiteApps ?? [
            { id: 'plexichat', label: 'Plexichat', icon: 'ph-chat-circle', color: 'chat', availability: 'available', artifactTypes: [] },
            { id: 'plexiscribe', label: 'PlexiScribe', icon: 'ph-notebook', color: 'scribe', availability: 'available', artifactTypes: ['plexiscribe'] },
            { id: 'plexiscript', label: 'PlexiScript', icon: 'ph-code', color: 'script', availability: 'available', artifactTypes: ['plexiscript'] },
            { id: 'plexiboard', label: 'PlexiBoard', icon: 'ph-chalkboard', color: 'board', availability: 'available', artifactTypes: ['whiteboard'] },
            { id: 'plexistash', label: 'PlexiStash', icon: 'ph-vault', color: 'stash', availability: 'available', artifactTypes: ['stash'] },
            { id: 'plexisum', label: 'PlexiSum', icon: 'ph-table', color: 'sum', availability: 'available', artifactTypes: ['sum'] },
        ],
        suiteRecentItems: overrides.suiteRecentItems ?? [],
        suiteArtifactsById: overrides.suiteArtifactsById ?? {},
        artifactItems: overrides.artifactItems ?? [],
        stashItems: overrides.stashItems ?? [],
        emptyStashDetails: overrides.emptyStashDetails ?? [],
        sumWorkbooks: overrides.sumWorkbooks ?? [],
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

        if (apiPath === '/auth/logout' && method === 'POST') {
            return fulfillJson({ success: true });
        }

        if (apiPath === '/auth/login' && method === 'POST') {
            return fulfillJson({
                token: 'playwright-session-token-12345',
                user: fixtures.user,
            });
        }

        if (apiPath === '/users/@me' && method === 'GET') {
            const hasAuth = Boolean(request.headers()['authorization'] || request.headers()['x-api-access-token']);
            return hasAuth
                ? fulfillJson(fixtures.user)
                : fulfillJson({ error: { message: 'Authentication required' } }, 401);
        }
        if (apiPath === '/users/@me/features' && method === 'GET') return fulfillJson(fixtures.features);
        const userPresenceMatch = apiPath.match(/^\/users\/([^/]+)\/presence$/);
        if (userPresenceMatch && method === 'GET') {
            return fulfillJson({ status: 'online' });
        }
        if (apiPath === '/users/search' && method === 'GET') {
            const username = (url.searchParams.get('username') || '').toLowerCase();
            const knownUsernames = ['playwright', ...Object.values(fixtures.membersByServer).flat().map(m => String(m.username || '').toLowerCase())];
            if (knownUsernames.includes(username)) {
                const member = Object.values(fixtures.membersByServer).flat().find(m => String(m.username || '').toLowerCase() === username);
                return fulfillJson({ id: member?.user_id || member?.id || 'search-user', username, avatar_url: null });
            }
            return fulfillJson({ error: { code: 404, message: 'User not found' } }, 404);
        }
        const userMatch = apiPath.match(/^\/users\/([^/]+)$/);
        if (userMatch && method === 'GET') {
            const userId = decodeURIComponent(userMatch[1]);
            if (String(userId) === String(fixtures.user.id)) {
                return fulfillJson(fixtures.user);
            }
            const member = Object.values(fixtures.membersByServer)
                .flat()
                .find(m => String(m.user_id || m.id) === String(userId));
            if (member) {
                return fulfillJson({
                    id: userId,
                    username: member.username || userId,
                    avatar_url: member.avatar_url || null,
                    status: member.presence?.status || 'online',
                });
            }
            return fulfillJson({ id: userId, username: userId, avatar_url: null, status: 'online' });
        }
        if (apiPath === '/users/@me/settings' && method === 'GET') return fulfillJson({ settings: fixtures.settings });
        if (apiPath === '/users/@me/settings/bulk' && method === 'PUT') return fulfillJson({ success: true });
        if (/^\/users\/@me\/settings\//.test(apiPath) && ['PUT', 'DELETE'].includes(method)) return fulfillJson({ success: true });
        if (apiPath === '/users/@me/notifications' && method === 'GET') {
            return fulfillJson({ notifications: overrides.notifications ?? [] });
        }
        if (apiPath === '/users/@me/notifications/read-all' && method === 'PUT') return fulfillJson({ success: true });
        if (/^\/users\/@me\/notifications\//.test(apiPath) && method === 'PUT') return fulfillJson({ success: true });
        if (apiPath === '/relationships' && method === 'POST') {
            const body = request.postDataJSON ? request.postDataJSON() : {};
            const userId = String(body?.user_id || 'new-friend');
            const rel = { user_id: userId, username: userId, status: 'pending_outgoing', avatar_url: null, presence: { status: 'offline' } };
            fixtures.relationships.push(rel);
            return fulfillJson(rel, 201);
        }
        if (/^\/relationships\//.test(apiPath) && method === 'DELETE') {
            const userId = decodeURIComponent(apiPath.split('/')[2] || '');
            fixtures.relationships = fixtures.relationships.filter(r => String(r.user_id) !== String(userId));
            return fulfillJson({ success: true });
        }
        if (/^\/relationships\/([^/]+)\/accept$/.test(apiPath) && method === 'PUT') {
            const userId = decodeURIComponent(apiPath.split('/')[2] || '');
            const rel = fixtures.relationships.find(r => String(r.user_id) === String(userId));
            if (rel) rel.status = 'friend';
            return fulfillJson(rel || { success: true });
        }
        const searchMessagesMatch = apiPath.match(/^\/channels\/([^/]+)\/messages\/search$/);
        if (searchMessagesMatch && method === 'GET') {
            const channelId = decodeURIComponent(searchMessagesMatch[1]);
            const query = (url.searchParams.get('content') || '').toLowerCase();
            const haystack = overrides.searchMessages?.[channelId] ?? fixtures.messagesByChannel[channelId] ?? [];
            const matches = haystack.filter(msg => !query || String(msg.content || '').toLowerCase().includes(query));
            return fulfillJson(matches);
        }

        if (apiPath === '/features/bookmarks' && method === 'GET') {
            return fulfillJson({ bookmarks: overrides.bookmarks ?? [] });
        }
        if (apiPath === '/features/bookmarks' && method === 'POST') {
            const body = request.postDataJSON ? request.postDataJSON() : {};
            const bookmark = {
                id: `bookmark-${Date.now()}`,
                message_id: body.message_id,
                conversation_id: body.conversation_id,
                label: body.label || null,
                message_content: 'Bookmarked message content',
                created_at: Date.now(),
            };
            (overrides.bookmarks ??= []).push(bookmark);
            return fulfillJson(bookmark, 201);
        }
        if (apiPath === '/features/scheduled-messages' && method === 'GET') {
            return fulfillJson({ scheduled_messages: overrides.scheduledMessages ?? [] });
        }
        if (apiPath === '/features/scheduled-messages' && method === 'POST') {
            const body = request.postDataJSON ? request.postDataJSON() : {};
            const scheduled = {
                id: `scheduled-${Date.now()}`,
                conversation_id: body.conversation_id,
                content: body.content,
                scheduled_at: body.scheduled_at,
                status: 'scheduled',
            };
            (overrides.scheduledMessages ??= []).push(scheduled);
            return fulfillJson(scheduled, 201);
        }
        if (apiPath === '/features/forward' && method === 'POST') return fulfillJson({ success: true });
        if (apiPath === '/features/users/@me/profile' && method === 'GET') {
            return fulfillJson(overrides.profile ?? { user_id: fixtures.user.id, bio: '', status: '', status_emoji: '', pronouns: '', location: '', timezone: 'UTC' });
        }
        const profileUserMatch = apiPath.match(/^\/features\/users\/([^/]+)\/profile$/);
        if (profileUserMatch && method === 'GET') {
            return fulfillJson(overrides.profile ?? { user_id: fixtures.user.id, bio: '', status: '', status_emoji: '', pronouns: '', location: '', timezone: 'UTC' });
        }
        if (apiPath === '/features/users/@me/profile' && method === 'PATCH') return fulfillJson({ success: true });

        const channelMessagesMatch = apiPath.match(/^\/channels\/([^/]+)\/messages$/);
        if (channelMessagesMatch && method === 'POST') {
            const channelId = decodeURIComponent(channelMessagesMatch[1]);
            const body = request.postDataJSON ? request.postDataJSON() : {};
            const message = {
                id: `msg-${Date.now()}`,
                channel_id: channelId,
                author_id: fixtures.user.id,
                author_username: fixtures.user.username,
                content: body.content || '',
                created_at: Date.now(),
                edited_at: null,
                reactions: [],
            };
            fixtures.messagesByChannel[channelId] = fixtures.messagesByChannel[channelId] || [];
            fixtures.messagesByChannel[channelId].push(message);
            return fulfillJson(message, 201);
        }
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
        if (/^\/servers\/?$/.test(apiPath) && method === 'GET') return fulfillJson(fixtures.servers);
        if (apiPath === '/health' && method === 'GET') return fulfillJson({ status: 'ok' });
        if (apiPath === '/status' && method === 'GET') return fulfillJson({ status: 'ok' });
        if (apiPath === '/version' && method === 'GET') return fulfillJson({ version: 'playwright' });
        if (apiPath === '/capabilities' && method === 'GET') return fulfillJson(fixtures.capabilities);
        if (apiPath === '/suite/apps' && method === 'GET') return fulfillJson({ schemaVersion: 1, apps: fixtures.suiteApps });
        if (apiPath === '/suite/home/recent' && method === 'GET') return fulfillJson({ schemaVersion: 1, items: fixtures.suiteRecentItems, total: fixtures.suiteRecentItems.length, hasMore: false });
        if (apiPath === '/suite/search' && method === 'GET') {
            const search = (url.searchParams.get('q') || '').toLowerCase();
            const items = [
                ...fixtures.suiteRecentItems,
                ...Object.values(fixtures.suiteArtifactsById),
                ...fixtures.stashItems.map(item => ({
                    ...item,
                    id: item.id,
                    appId: 'plexistash',
                    artifactType: 'stash',
                })),
                ...fixtures.sumWorkbooks.map(item => ({
                    ...item,
                    id: item.id,
                    appId: 'plexisum',
                    artifactType: 'sum',
                })),
            ].filter(item => [item.title, item.summary, item.artifactType, item.appId]
                .some(value => String(value || '').toLowerCase().includes(search)));
            return fulfillJson({ schemaVersion: 1, items, total: items.length, hasMore: false });
        }
        if (apiPath === '/suite/stash/items' && method === 'GET') {
            const search = (url.searchParams.get('search') || '').toLowerCase();
            const items = fixtures.stashItems.filter(item => !search || [item.title, item.description, item.item_type, item.scope].some(value => String(value || '').toLowerCase().includes(search)));
            return fulfillJson({ items, total: items.length, has_more: false });
        }
        if (apiPath === '/suite/stash/items' && method === 'POST') {
            const body = request.postDataJSON ? request.postDataJSON() : {};
            const item = { id: `stash-${fixtures.stashItems.length + 1}`, owner_id: fixtures.user.id, item_type: body.item_type || 'note', title: body.title || 'Untitled note', description: body.description || null, scope: body.scope || 'personal', server_id: body.server_id || null, pinned: false, current_version_id: null, media_object_id: null };
            fixtures.stashItems.unshift(item);
            return fulfillJson(item, 201);
        }
        const stashItemMatch = apiPath.match(/^\/suite\/stash\/items\/([^/]+)$/);
        if (stashItemMatch && method === 'GET') {
            const itemId = decodeURIComponent(stashItemMatch[1]);
            const item = fixtures.stashItems.find(entry => String(entry.id) === itemId);
            if (fixtures.emptyStashDetails.includes(itemId)) return fulfillJson({});
            return item
                ? fulfillJson(item)
                : fulfillJson({ error: { message: 'Stash item not found' } }, 404);
        }
        const stashPinMatch = apiPath.match(/^\/suite\/stash\/items\/([^/]+)\/pin$/);
        if (stashPinMatch && method === 'POST') {
            const item = fixtures.stashItems.find(entry => String(entry.id) === decodeURIComponent(stashPinMatch[1]));
            const body = request.postDataJSON ? request.postDataJSON() : {};
            if (!item) return fulfillJson({ error: { message: 'Stash item not found' } }, 404);
            item.pinned = Boolean(body.pinned);
            return fulfillJson(item);
        }
        const sumWorkbookMatch = apiPath.match(/^\/suite\/sum\/workbooks\/([^/]+)$/);
        if (sumWorkbookMatch && method === 'GET') {
            const workbook = fixtures.sumWorkbooks.find(entry => String(entry.id) === decodeURIComponent(sumWorkbookMatch[1]));
            return workbook
                ? fulfillJson({ ...workbook, sheets: workbook.sheets || [{ id: 'sheet-1', name: 'Sheet 1', position: 0 }] })
                : fulfillJson({ error: { message: 'Workbook not found' } }, 404);
        }
        if (apiPath === '/suite/sum/workbooks' && method === 'GET') return fulfillJson({ items: fixtures.sumWorkbooks, total: fixtures.sumWorkbooks.length, has_more: false });
        if (apiPath === '/suite/sum/workbooks' && method === 'POST') {
            const body = request.postDataJSON ? request.postDataJSON() : {};
            const workbook = { id: `workbook-${fixtures.sumWorkbooks.length + 1}`, title: body.title || 'Untitled workbook', scope: body.scope || 'personal', server_id: body.server_id || null, current_revision: 0, sheets: [{ id: `sheet-${fixtures.sumWorkbooks.length + 1}`, name: 'Sheet 1', position: 0 }] };
            fixtures.sumWorkbooks.unshift(workbook);
            return fulfillJson(workbook, 201);
        }
        if (apiPath === '/artifacts' && method === 'GET') {
            const artifactType = url.searchParams.get('artifact_type') || '';
            const types = artifactType.split(',').map(value => value.trim()).filter(Boolean);
            const items = fixtures.artifactItems.filter(item => !types.length || types.includes(item.artifact_type));
            return fulfillJson({ items, total: items.length, has_more: false });
        }
        if (apiPath === '/artifacts' && method === 'POST') {
            const body = request.postDataJSON ? request.postDataJSON() : {};
            const now = Date.now();
            const artifact = {
                id: `artifact-${fixtures.artifactItems.length + 1}`,
                artifact_type: body.artifact_type || 'plexiscribe',
                title: body.title || 'Untitled',
                summary: body.summary || null,
                status: body.status || 'completed',
                scope: { conversationId: null, channelId: null, serverId: null },
                createdAt: now,
                updatedAt: now,
                payload: body.payload || {},
            };
            fixtures.artifactItems.unshift(artifact);
            fixtures.suiteArtifactsById[artifact.id] = artifact;
            return fulfillJson(artifact, 201);
        }
        const suiteArtifactMatch = apiPath.match(/^\/artifacts\/([^/]+)$/);
        if (suiteArtifactMatch && method === 'GET') {
            const artifactId = decodeURIComponent(suiteArtifactMatch[1]);
            const artifact = fixtures.suiteArtifactsById[artifactId];
            return fulfillJson(artifact || { error: { message: 'Artifact not found' } }, artifact ? 200 : 404);
        }
        if (apiPath === '/channels/ack/bulk' && method === 'POST') return fulfillJson({ success: true });
        if (apiPath === '/reports/messages' && method === 'POST') return fulfillJson({ success: true });
        const pinsMatch = apiPath.match(/^\/channels\/([^/]+)\/pins$/);
        if (pinsMatch && method === 'GET') {
            const channelId = decodeURIComponent(pinsMatch[1]);
            return fulfillJson(overrides.pinnedMessages?.[channelId] ?? []);
        }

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
 * Create a logged-in session for browser tests.
 *
 * By default this seeds the client-side bearer storage and navigates directly
 * to `/app`. Visible login-flow tests opt into the real `/login` form so the
 * mocked-session setup does not race the login page's redirect.
 */
async function createSession(page, overrides = {}) {
    const sessionPayload = {
        token: overrides.token || 'playwright-session-token-12345',
        user: overrides.user || { id: 'pw-user', username: 'playwright' },
        server_address: overrides.server_address || 'https://example.com',
    };

    // Capture client-side errors so a bootstrap failure is diagnosable instead
    // of a bare waitForFunction timeout.
    const bootErrors = [];
    page.on('pageerror', (error) => bootErrors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
        if (message.type() === 'error') bootErrors.push(`console.error: ${message.text()}`);
    });

    if (!page.__plexiApiMocked) {
        await mockPlexiApi(page, { user: sessionPayload.user });
    }

    if (page.__plexiApiMocked && !overrides.useLoginUi) {
        // Seed storage before the document loads.  The API module and auth
        // bootstrap run during page evaluation, so setting these values after
        // /login has loaded races the first authentication check.
        await page.addInitScript((payload) => {
            localStorage.setItem('plexichat_server_url', payload.server_address);
            sessionStorage.setItem('plexichat_api_access_token', payload.token);
        }, sessionPayload);
        // The mocked session is already authenticated. Navigate directly to
        // the protected app instead of going through login.js's asynchronous
        // redirect, which races page.goto()/waitForURL when tests run in
        // parallel. Visible login-flow tests still use /login explicitly.
        await page.goto('/app');
        try {
            await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });
        } catch (waitError) {
            const errorSummary = bootErrors.length ? `\nClient errors during bootstrap:\n${bootErrors.join('\n')}` : '';
            throw new Error(`App did not finish bootstrapping within 10s.${errorSummary}`, { cause: waitError });
        }
        return { status: 200, body: { success: true, mocked: true } };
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
            request.url().endsWith('/api/v1/auth/login')
            && request.method() === 'POST'
        ));
        const sessionResponsePromise = page.waitForResponse(response => (
            response.url().endsWith('/api/v1/auth/login')
            && response.request().method() === 'POST'
        ));

        await page.locator('#login-form button[type="submit"]').click();

        const sessionRequest = await sessionRequestPromise;
        const sessionResponse = await sessionResponsePromise;
        const sessionStatus = sessionResponse.status();

        if (sessionStatus !== 200) {
            const responseBody = await sessionResponse.json().catch(error => ({ success: false, error: error.message }));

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
        const response = await apiContext.post('/api/v1/auth/login', {
            data: {
                username: sessionPayload.user.username,
                password: overrides.password || 'playwright-password',
            },
        });

        const body = await response.json().catch(error => ({ success: false, error: error.message }));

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
        const response = await fetch('/api/v1/auth/logout', {
            method: 'POST',
            credentials: 'same-origin',
        });

        const body = response.status === 204
            ? { success: true }
            : await response.json().catch(() => ({}));
        return {
            status: response.status,
            body,
        };
    });
}

module.exports = {
    APP_ORIGIN,
    BACKEND_ORIGIN,
    createSession,
    logoutSession,
    seedLocalStorage,
    mockPlexiApi,
    authenticateWithMocks,
};