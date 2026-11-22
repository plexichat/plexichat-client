// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

/**
 * Browser coverage for the two surfaces the app.js and voice.js splits moved
 * into separate modules:
 *
 *  - the composer listeners (``app/listeners-composer.js``): Enter sends,
 *    Shift+Enter keeps a newline, and an empty box never reaches the API;
 *  - the voice control panel (``voice/media.js`` + ``voice/ui.js``): joining
 *    reveals the panel with its controls, and disconnecting hides it again.
 *
 * Both are wiring that only exists once the modules are actually imported and
 * merged onto their managers, so a missing import or a lost ``this`` binding
 * fails here even though the unit suites still pass.
 */

const CHANNEL_PATH = '/app/servers/server-1/channels/channel-1';
const MESSAGES_PATH = /\/channels\/channel-1\/messages$/;

async function bootChannel(page) {
    const { session } = await authenticateWithMocks(page);
    expect(session.status).toBe(200);
    await page.goto(CHANNEL_PATH);
    await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, {
        timeout: 10000,
    });
}

/** Record every POST that would create a message in the channel. */
function recordSends(page) {
    const sends = [];
    page.on('request', (request) => {
        if (request.method() === 'POST' && MESSAGES_PATH.test(request.url())) {
            sends.push(request);
        }
    });
    return sends;
}

test.describe('Composer wiring', () => {
    test('Enter sends the typed message', async ({ page }) => {
        await bootChannel(page);
        const sends = recordSends(page);

        const input = page.locator('#message-input');
        await input.fill('hello from the composer spec');
        await input.press('Enter');

        await expect.poll(() => sends.length, { timeout: 10000 }).toBe(1);
        expect(sends[0].postData() || '').toContain('hello from the composer spec');
        // A successful send clears the box, which is the visible half of the
        // send handler that lives in the listeners module.
        await expect(input).toHaveValue('');
    });

    test('Shift+Enter inserts a newline instead of sending', async ({ page }) => {
        await bootChannel(page);
        const sends = recordSends(page);

        const input = page.locator('#message-input');
        await input.fill('first line');
        await input.press('Shift+Enter');
        await input.pressSequentially('second line');

        expect(sends).toHaveLength(0);
        const value = await input.inputValue();
        expect(value).toContain('first line');
        expect(value.split('\n').length).toBeGreaterThan(1);
    });

    test('an empty composer does not reach the API', async ({ page }) => {
        await bootChannel(page);
        const sends = recordSends(page);

        const input = page.locator('#message-input');
        await input.fill('   ');
        await input.press('Enter');
        // Give a (wrongly) fired request time to appear before asserting.
        await page.waitForTimeout(500);

        expect(sends).toHaveLength(0);
    });
});

test.describe('Voice control panel', () => {
    test('joining shows the panel controls and disconnecting hides it', async ({ page }) => {
        await bootChannel(page);

        // The panel is built and updated by the media/ui method modules that
        // voice.js merges onto the manager; drive those the way a join does.
        const mounted = await page.evaluate(() => {
            const vm = window.VoiceManager;
            if (!vm) throw new Error('VoiceManager missing from the app bundle');
            vm._setupVoiceUI();
            vm.currentChannelId = 'channel-1';
            vm.currentChannel = { id: 'channel-1', name: 'voice' };
            vm._updateVoiceUI();
            return Boolean(document.getElementById('voice-panel'));
        });
        expect(mounted).toBe(true);

        const panel = page.locator('#voice-panel');
        await expect(panel).toBeVisible();
        await expect(panel.locator('#voice-connection-status')).toHaveCount(1);
        await expect(panel.locator('#voice-participants')).toHaveCount(1);
        for (const id of ['#voice-ptt-btn', '#voice-video-btn', '#voice-screen-btn', '#voice-fullscreen-btn', '#voice-disconnect-btn']) {
            await expect(panel.locator(id)).toHaveCount(1);
        }

        // The disconnect button is wired to leaveChannel by the panel builder.
        await panel.locator('#voice-disconnect-btn').click();
        await page.waitForFunction(() => {
            const vm = window.VoiceManager;
            return !vm.currentChannelId
                && document.getElementById('voice-panel')?.classList.contains('hidden');
        }, null, { timeout: 10000 });
        await expect(page.locator('#voice-panel')).toBeHidden();
    });

    test('mute toggling keeps the manager methods bound', async ({ page }) => {
        await bootChannel(page);

        const result = await page.evaluate(() => {
            const vm = window.VoiceManager;
            const before = vm.isMuted;
            vm.toggleMute();
            const after = vm.isMuted;
            vm.toggleMute();
            return { before, after, restored: vm.isMuted };
        });

        expect(result.before).toBe(false);
        expect(result.after).toBe(true);
        expect(result.restored).toBe(false);
    });
});
