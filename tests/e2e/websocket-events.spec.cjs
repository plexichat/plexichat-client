// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

const CHANNEL_FIXTURES = {
    messagesByChannel: {
        'channel-1': [
            {
                id: 'msg-ws-1',
                channel_id: 'channel-1',
                author_id: 'friend-1',
                author_username: 'teammate',
                content: 'Original websocket message',
                created_at: Date.now() - 10000,
                edited_at: null,
                reactions: [],
            },
        ],
    },
};

/**
 * Dispatch a gateway DISPATCH event through the live WebSocketManager. The
 * e2e harness replaces window.WebSocket with a no-op stub, so the only way the
 * gateway handlers run is by invoking handleMessage directly — exactly the
 * path onMessage uses for a real server frame.
 */
async function dispatchGateway(page, eventType, data) {
    await page.evaluate(({ eventType, data }) => {
        window.WebSocketManager.handleMessage({ op: 0, t: eventType, d: data });
    }, { eventType, data });
}

async function openChannel(page, apiOverrides = {}) {
    const { session } = await authenticateWithMocks(page, {
        api: { ...CHANNEL_FIXTURES, ...apiOverrides },
    });
    expect(session.status).toBe(200);
    await page.goto('/app/servers/server-1/channels/channel-1');
    await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });
    await expect(page.locator('.message', { hasText: 'Original websocket message' })).toBeVisible();
}

test.describe('WebSocket gateway events', () => {
    test('MESSAGE_CREATE appends a live message from another user', async ({ page }) => {
        await openChannel(page);

        await dispatchGateway(page, 'MESSAGE_CREATE', {
            id: 'msg-live-1',
            channel_id: 'channel-1',
            author_id: 'friend-1',
            author_username: 'teammate',
            content: 'Arrived over the gateway',
            created_at: Date.now(),
        });

        await expect(page.locator('.message', { hasText: 'Arrived over the gateway' })).toBeVisible();
        await expect(page.locator('.message', { hasText: 'Arrived over the gateway' })).toContainText('teammate');
    });

    test('MESSAGE_UPDATE re-renders the message with new content and an edited marker', async ({ page }) => {
        await openChannel(page);

        await dispatchGateway(page, 'MESSAGE_UPDATE', {
            id: 'msg-ws-1',
            channel_id: 'channel-1',
            author_id: 'friend-1',
            author_username: 'teammate',
            content: 'Updated content',
            created_at: Date.now() - 10000,
            edited_at: Date.now(),
        });

        await expect(page.locator('.message', { hasText: 'Updated content' })).toBeVisible();
        await expect(page.locator('.message', { hasText: 'Updated content' })).toContainText('(edited)');
        await expect(page.locator('.message', { hasText: 'Original websocket message' })).toHaveCount(0);
    });

    test('MESSAGE_DELETE removes the message from the DOM and state', async ({ page }) => {
        await openChannel(page);

        await dispatchGateway(page, 'MESSAGE_DELETE', {
            id: 'msg-ws-1',
            channel_id: 'channel-1',
        });

        await expect(page.locator('.message', { hasText: 'Original websocket message' })).toHaveCount(0);
        const inState = await page.evaluate(() => {
            const messages = window.AppState?.messages?.['channel-1'] || [];
            return messages.some((m) => String(m.id) === 'msg-ws-1');
        });
        expect(inState).toBe(false);
    });

    test('MESSAGE_REACTION_ADD renders a reaction chip and REMOVE clears it', async ({ page }) => {
        await openChannel(page);

        await dispatchGateway(page, 'MESSAGE_REACTION_ADD', {
            message_id: 'msg-ws-1',
            channel_id: 'channel-1',
            user_id: 'friend-1',
            emoji: '🔥',
        });

        const reaction = page.locator('.reaction', { hasText: '🔥' });
        await expect(reaction).toBeVisible();
        await expect(reaction.locator('.reaction-count')).toHaveText('1');

        await dispatchGateway(page, 'MESSAGE_REACTION_REMOVE', {
            message_id: 'msg-ws-1',
            channel_id: 'channel-1',
            user_id: 'friend-1',
            emoji: '🔥',
        });

        await expect(page.locator('.reaction', { hasText: '🔥' })).toHaveCount(0);
    });

    test('TYPING_START shows the typing indicator and TYPING_STOP hides it', async ({ page }) => {
        await openChannel(page);

        await dispatchGateway(page, 'TYPING_START', {
            channel_id: 'channel-1',
            user_id: 'friend-1',
            username: 'teammate',
        });

        const indicator = page.locator('.typing-indicator');
        await expect(indicator).toBeVisible();
        await expect(indicator).toContainText('teammate is typing');

        await dispatchGateway(page, 'TYPING_STOP', {
            channel_id: 'channel-1',
            user_id: 'friend-1',
        });

        await expect(page.locator('.typing-indicator')).toHaveCount(0);
    });

    test('PRESENCE_UPDATE updates the current user status display', async ({ page }) => {
        await openChannel(page);

        await dispatchGateway(page, 'PRESENCE_UPDATE', {
            user_id: 'pw-user',
            status: 'idle',
        });

        await expect(page.locator('#status-display')).toHaveText('Away');
        await expect(page.locator('#user-presence-dot')).toHaveClass(/idle/);

        await dispatchGateway(page, 'PRESENCE_UPDATE', {
            user_id: 'pw-user',
            status: 'online',
        });

        await expect(page.locator('#status-display')).toHaveText('Online');
    });

    test('GUILD_MEMBER_ADD adds the member to the server member list', async ({ page }) => {
        await openChannel(page);

        await dispatchGateway(page, 'GUILD_MEMBER_ADD', {
            server_id: 'server-1',
            user_id: 'new-member-9',
            username: 'newbie',
            roles: [],
            presence: { status: 'online' },
        });

        const memberList = page.locator('#members-list');
        await expect(memberList).toBeVisible();
        await expect(memberList.locator('.member-item', { hasText: 'newbie' })).toBeVisible();
    });

    test('SECURITY_LOGOUT surfaces the security precaution modal', async ({ page }) => {
        await openChannel(page);

        await dispatchGateway(page, 'SECURITY_LOGOUT', {
            message: 'Your session was revoked by an administrator.',
        });

        const modal = page.locator('#security-logout-modal');
        await expect(modal).toBeVisible();
        await expect(modal).toContainText('Your session was revoked by an administrator.');
        await expect(modal.locator('#security-logout-login-btn')).toBeVisible();
    });

    test('HELLO with a heartbeat interval starts heartbeats and identifies', async ({ page }) => {
        await openChannel(page);

        // Dispatch a real HELLO frame (op 10) and assert the client sends an IDENTIFY.
        const identifySent = page.evaluate(() => new Promise((resolve) => {
            const originalSend = window.WebSocketManager.send.bind(window.WebSocketManager);
            window.WebSocketManager.send = (payload) => {
                if (payload && payload.op === 2) {
                    window.WebSocketManager.send = originalSend;
                    resolve(payload);
                }
            };
            window.WebSocketManager.handleMessage({ op: 10, d: { heartbeat_interval: 15000 } });
            // Fallback in case no identify fires (heartbeat setup path diverges).
            setTimeout(() => {
                window.WebSocketManager.send = originalSend;
                resolve(null);
            }, 500);
        }));

        const identifyPayload = await identifySent;
        expect(identifyPayload).not.toBeNull();
        expect(identifyPayload.d.token).toBeTruthy();
    });
});
