// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

test.describe('Notifications', () => {
    test('renders notifications and the unread badge count', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                notifications: [
                    { id: 'n1', type: 'message', title: 'New message', content_preview: 'teammate said hi', read: false },
                    { id: 'n2', type: 'mention', title: 'Mentioned', content_preview: 'you were mentioned', read: true },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        await expect(page.locator('#notification-badge')).toContainText('1');
        await page.locator('#notifications-btn').click();
        await expect(page.locator('#notification-dropdown')).not.toHaveClass(/hidden/);
        await expect(page.locator('#notification-list')).toContainText('teammate said hi');
    });

    test('mark all read posts to the endpoint, clears the badge and strips every unread treatment', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                notifications: [
                    { id: 'n1', type: 'message', title: 'New message', content_preview: 'hello', read: false },
                ],
            },
        });
        expect(session.status).toBe(200);

        const requestPromise = page.waitForRequest(request =>
            request.url().includes('/api/v1/users/@me/notifications/read-all') && request.method() === 'PUT'
        );

        await page.goto('/app');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });
        await expect(page.locator('#notification-badge')).toContainText('1');
        await page.locator('#notifications-btn').click();
        await page.locator('#mark-all-read-btn').click();

        await requestPromise;
        await expect(page.locator('#notification-badge')).toHaveClass(/hidden/);
        // The row itself loses the unread class AND its accent dot — the
        // badge hiding is only part of the contract.
        await expect(page.locator('.notification-item.unread')).toHaveCount(0);
        const dotStates = await page.evaluate(() =>
            [...document.querySelectorAll('.notification-item')].map(item =>
                getComputedStyle(item, '::after').content
            )
        );
        expect(dotStates).toEqual(['none']);
    });

    test('unread rows render an accent dot and bolder title; read rows show neither', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: {
                servers: [],
                relationships: [],
                notifications: [
                    { id: 'n1', type: 'message', title: 'Unread one', content_preview: 'ping', read: false },
                    { id: 'n2', type: 'message', title: 'Read one', content_preview: 'pong', read: true },
                ],
            },
        });
        expect(session.status).toBe(200);

        await page.goto('/app');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });
        await page.locator('#notifications-btn').click();

        const rows = await page.evaluate(() =>
            [...document.querySelectorAll('.notification-item')].map(item => {
                const after = getComputedStyle(item, '::after');
                return {
                    unread: item.classList.contains('unread'),
                    dot: after.content,
                    dotColor: after.backgroundColor,
                    titleWeight: getComputedStyle(item.querySelector('.notification-title')).fontWeight,
                };
            })
        );

        expect(rows).toHaveLength(2);
        const unread = rows.find(row => row.unread);
        const read = rows.find(row => !row.unread);
        expect(unread.dot).not.toBe('none');
        expect(unread.titleWeight).toBe('600');
        expect(read.dot).toBe('none');
        expect(read.titleWeight).toBe('500');

        // The unread dot color must resolve to the app's accent.
        const accent = await page.evaluate(() => {
            const probe = document.createElement('span');
            probe.style.color = 'var(--accent)';
            document.body.appendChild(probe);
            const resolved = getComputedStyle(probe).color;
            probe.remove();
            return resolved;
        });
        expect(unread.dotColor).toBe(accent);
    });

    test('hides the badge when there are no notifications', async ({ page }) => {
        const { session } = await authenticateWithMocks(page, {
            api: { servers: [], relationships: [], notifications: [] },
        });
        expect(session.status).toBe(200);

        await page.goto('/app');
        await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

        await expect(page.locator('#notification-badge')).toHaveClass(/hidden/);
    });
});
