// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

const BASE_FIXTURES = {
    messagesByChannel: {
        'channel-1': [
            {
                id: 'msg-ui-1',
                channel_id: 'channel-1',
                author_id: 'friend-1',
                author_username: 'teammate',
                content: 'Surface message for UI interactions',
                created_at: Date.now() - 5000,
                edited_at: null,
                reactions: [],
            },
        ],
    },
};

async function openChannel(page, apiOverrides = {}) {
    const { session } = await authenticateWithMocks(page, {
        api: { ...BASE_FIXTURES, ...apiOverrides },
    });
    expect(session.status).toBe(200);
    await page.goto('/app/servers/server-1/channels/channel-1');
    await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });
    await expect(page.locator('.message', { hasText: 'Surface message for UI interactions' })).toBeVisible();
}

test.describe('UI surface', () => {
    test('opens the member profile modal from the message author', async ({ page }) => {
        await openChannel(page);

        await page.locator('.clickable-author').first().click();

        const modal = page.locator('#user-profile-modal');
        await expect(modal).toBeVisible();
        await expect(modal.locator('#profile-username')).toContainText('teammate');
        await expect(modal.locator('#profile-user-id')).toContainText('friend-1');
    });

    test('message context menu offers reply, pin, and report actions', async ({ page }) => {
        await openChannel(page);

        await page.locator('.message').first().click({ button: 'right' });

        const menu = page.locator('#context-menu');
        await expect(menu).toBeVisible();
        const replyItem = menu.locator('.context-menu-item[data-action="reply"]');
        await expect(replyItem).toBeVisible();
        await expect(replyItem.locator('.context-menu-label')).toHaveText('Reply');
        await expect(menu.locator('.context-menu-item[data-action="pin"]')).toBeVisible();
        await expect(menu.locator('.context-menu-item[data-action="report-message"]')).toBeVisible();
    });

    test('reply action populates the reply indicator above the composer', async ({ page }) => {
        await openChannel(page);

        await page.locator('.message').first().click({ button: 'right' });
        await page.locator('#context-menu .context-menu-item[data-action="reply"]').click();

        const indicator = page.locator('.reply-indicator');
        await expect(indicator).toBeVisible();
        await expect(indicator).toContainText('Replying to');
        await expect(indicator).toContainText('teammate');
        const replyState = await page.evaluate(() => Boolean(window.AppState?.replyingTo));
        expect(replyState).toBe(true);
    });

    test('emoji picker opens from the message action bar', async ({ page }) => {
        await openChannel(page);

        // The message action bar is hover-revealed on desktop; touch devices
        // (which have no hover) reveal it by tapping the message (the app adds
        // .show-actions). Emulate the matching interaction per pointer type.
        const message = page.locator('.message').first();
        if (await page.evaluate(() => window.matchMedia('(hover: none)').matches)) {
            await message.evaluate((el) => el.classList.add('show-actions'));
        } else {
            await message.hover();
        }
        await message.locator('.emoji-btn').click();

        await expect(page.locator('#emoji-picker')).not.toHaveClass(/hidden/);
        await expect(page.locator('#emoji-picker')).toBeVisible();
    });

    test('picking an emoji sends the reaction and paints the chip', async ({ page }) => {
        await openChannel(page);

        const message = page.locator('.message').first();
        if (await page.evaluate(() => window.matchMedia('(hover: none)').matches)) {
            await message.evaluate((el) => el.classList.add('show-actions'));
        } else {
            await message.hover();
        }
        await message.locator('.emoji-btn').click();
        await expect(page.locator('#emoji-picker')).toBeVisible();

        // Pin the category so the first item is a plain unicode emoji rather
        // than a server emoji (or the empty server tab).
        await page.locator('#emoji-picker .emoji-tab[data-category="Smileys"]').click();
        const item = page.locator('#emoji-picker .emoji-item:not(.custom-emoji)').first();
        const emoji = await item.getAttribute('data-emoji');
        expect(emoji).toBeTruthy();

        const put = page.waitForRequest(request =>
            request.method() === 'PUT' && request.url().includes('/reactions/')
        );
        await item.click();
        await put;

        // The picker drives window.addReaction, whose optimistic update paints
        // the chip before the server confirms.
        const chip = page.locator(`.reaction[data-emoji="${emoji}"]`);
        await expect(chip).toBeVisible();
        await expect(chip.locator('.reaction-count')).toHaveText('1');
        await expect(chip).toHaveClass(/me/);
    });

    test('report modal submits a message report through the API', async ({ page }) => {
        await openChannel(page);

        await page.locator('.message').first().click({ button: 'right' });
        await page.locator('#context-menu .context-menu-item[data-action="report-message"]').click();

        const modal = page.locator('#report-message-modal');
        await expect(modal).toBeVisible();
        await expect(modal.locator('.report-preview-content')).toContainText('Surface message for UI interactions');

        const reportRequest = page.waitForRequest(request =>
            request.url().includes('/api/v1/reports/messages') && request.method() === 'POST'
        );

        // The report dialog requires a category before it will submit.
        await modal.locator('#report-msg-category').selectOption('spam');
        await modal.locator('#report-msg-reason').fill('Testing the report flow');
        await modal.locator('#submit-msg-report-btn').click();

        const sent = await reportRequest;
        expect(sent.postDataJSON()).toMatchObject({
            message_id: 'msg-ui-1',
            channel_id: 'channel-1',
            reason: 'Testing the report flow',
            category: 'spam',
        });
        await expect(modal).toHaveClass(/hidden/);
    });

    test('clicking a PDF attachment opens the PDF preview modal', async ({ page }) => {
        await openChannel(page, {
            messagesByChannel: {
                'channel-1': [
                    {
                        ...BASE_FIXTURES.messagesByChannel['channel-1'][0],
                        attachments: [
                            { filename: 'document.pdf', url: '/api/v1/media/attachments/pdf-1', hash: 'hash-pdf-1' },
                        ],
                    },
                ],
            },
        });

        await page.locator('.clickable-pdf').first().click();

        const modal = page.locator('#pdf-preview-modal');
        await expect(modal).toBeVisible();
        await expect(modal.locator('#pdf-preview-title')).toHaveText('document.pdf');
        await expect(modal.locator('#pdf-download-btn')).toHaveAttribute('download', 'document.pdf');
    });

    test('attachment report button opens the report-content modal', async ({ page }) => {
        await openChannel(page, {
            messagesByChannel: {
                'channel-1': [
                    {
                        ...BASE_FIXTURES.messagesByChannel['channel-1'][0],
                        attachments: [
                            { filename: 'photo.jpg', url: '/api/v1/media/attachments/img-1', hash: 'hash-img-1' },
                        ],
                    },
                ],
            },
        });

        await page.locator('.attachment-report-btn').first().click();

        const modal = page.locator('#report-content-modal');
        await expect(modal).toBeVisible();
        await expect(modal.locator('#report-attachment option')).toHaveCount(1);
        await expect(modal.locator('#report-attachment')).toHaveValue('0');

        const reportRequest = page.waitForRequest(request =>
            request.url().includes('/api/v1/media/report') && request.method() === 'POST'
        );
        await modal.locator('#report-details').fill('Inappropriate image');
        await modal.locator('#submit-report-btn').click();
        const sent = await reportRequest;
        expect(sent.postDataJSON()).toMatchObject({
            hash_value: 'hash-img-1',
            reason: 'inappropriate',
            message_id: 'msg-ui-1',
        });
        await expect(modal).toHaveClass(/hidden/);
    });

    test('pinned messages modal lists pinned messages for the channel', async ({ page }) => {
        await openChannel(page, {
            pinnedMessages: {
                'channel-1': [
                    {
                        id: 'pin-1',
                        channel_id: 'channel-1',
                        author_id: 'friend-1',
                        author_username: 'teammate',
                        content: 'This message is pinned for the channel',
                        created_at: Date.now() - 60000,
                    },
                ],
            },
        });

        await page.locator('#pinned-btn').click();

        const modal = page.locator('#pinned-messages-modal');
        await expect(modal).toBeVisible();
        await expect(modal.locator('.pinned-content')).toContainText('This message is pinned for the channel');
        await expect(modal.locator('.pinned-author')).toContainText('teammate');
    });
});
