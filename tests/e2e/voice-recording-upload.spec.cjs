// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

// The recorder used to base64 the clip and POST it to /features/voice-messages
// as a data: URL, which the server's storage-URL screen rejects, so recording
// never worked. This drives the real composer UI (record -> Send) against the
// mocked API and asserts the clip leaves through the multipart upload endpoint.

async function stubMicrophoneAndRecorder(page) {
    await page.addInitScript(() => {
        const track = { stop() {} };
        const stream = { getTracks: () => [track] };

        if (!navigator.mediaDevices) {
            Object.defineProperty(navigator, 'mediaDevices', {
                configurable: true,
                value: {},
            });
        }
        navigator.mediaDevices.getUserMedia = async () => stream;

        class FakeMediaRecorder {
            constructor(source) {
                this.stream = source;
                this.state = 'inactive';
                this.ondataavailable = null;
                this.onstop = null;
            }

            start() {
                this.state = 'recording';
                // Emit one chunk synchronously so the recorder buffer is
                // populated before the test clicks Send.
                if (typeof this.ondataavailable === 'function') {
                    this.ondataavailable({
                        data: new Blob(['voice-clip'], { type: 'audio/webm' }),
                    });
                }
            }

            stop() {
                this.state = 'inactive';
                if (typeof this.onstop === 'function') this.onstop();
            }
        }

        Object.defineProperty(window, 'MediaRecorder', {
            configurable: true,
            writable: true,
            value: FakeMediaRecorder,
        });
    });
}

test.describe('Voice message recording', () => {
    test('uploads the recording as multipart instead of a data: URL', async ({ page }) => {
        await stubMicrophoneAndRecorder(page);

        const { session } = await authenticateWithMocks(page);
        expect(session.status).toBe(200);

        const uploads = [];
        const metadataPosts = [];
        page.on('request', (request) => {
            const url = request.url();
            if (url.endsWith('/api/v1/features/voice-messages/upload')) {
                uploads.push(request);
            }
            if (/\/api\/v1\/features\/voice-messages$/.test(url)) {
                metadataPosts.push(request);
            }
        });

        await page.goto('/app/servers/server-1/channels/channel-1');
        await page.waitForFunction(
            () => window.PLEXICHAT_APP_BOOTSTRAPPED === true,
            null,
            { timeout: 10000 },
        );

        await page.locator('#voice-msg-btn').click();
        const sendButton = page.locator('#voice-rec-send-btn');
        await expect(sendButton).toBeEnabled();
        await sendButton.click();

        await expect.poll(() => uploads.length, { timeout: 10000 }).toBe(1);
        // The data:-URL metadata endpoint must never be used.
        expect(metadataPosts).toHaveLength(0);

        const upload = uploads[0];
        expect(upload.method()).toBe('POST');
        expect(upload.headers()['content-type'] || '').toContain(
            'multipart/form-data',
        );
        expect(upload.postData() || '').not.toContain('data:audio');
    });

    test('cancelling a recording discards the clip without uploading', async ({
        page,
    }) => {
        await stubMicrophoneAndRecorder(page);

        const { session } = await authenticateWithMocks(page);
        expect(session.status).toBe(200);

        const voiceRequests = [];
        page.on('request', (request) => {
            if (/\/api\/v1\/features\/voice-messages(\/upload)?$/.test(request.url())) {
                voiceRequests.push(request);
            }
        });

        await page.goto('/app/servers/server-1/channels/channel-1');
        await page.waitForFunction(
            () => window.PLEXICHAT_APP_BOOTSTRAPPED === true,
            null,
            { timeout: 10000 },
        );

        await page.locator('#voice-msg-btn').click();
        const panel = page.locator('#voice-recorder-panel');
        await expect(panel).toBeVisible();

        await page.locator('#voice-rec-cancel-btn').click();
        await expect(panel).toHaveClass(/hidden/);

        // Give any (unexpected) send a chance to fire before asserting none did.
        await page.waitForTimeout(500);
        expect(voiceRequests).toHaveLength(0);
    });
});
