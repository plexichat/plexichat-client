/**
 * Usability regression: the webhook Edit handler pre-filled the name prompt
 * with `.webhook-item-name`'s textContent. That node also holds the "Signed"
 * badge rendered for webhooks with require_signed_deliveries, so the prompt
 * opened with "Deploy Bot Signed" and pressing OK PATCHed the badge text into
 * the stored name -- every edit of a signed webhook corrupted its name. The
 * prefill must come from the stored name, not the rendered label.
 *
 * Scalar assertions only (prompt arguments + rendered text) -- no happy-dom
 * DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

globalThis.AppState = window.AppState = {
    currentUser: { id: 'user-a' },
    currentServer: { id: 'srv-a' },
    channels: { 'srv-a': [{ id: 'ch-1', name: 'general', channel_type: 'text' }] },
};
globalThis.PlexiAPI = window.PlexiAPI = {
    getAuthenticatedMediaUrl: (url) => url,
};

const { renderServerWebhooksList } = await import(
    '../../src/js/modules/servers/parts/server-settings-data.js'
);

test('editing a signed webhook prefills the name without the Signed badge', () => {
    document.body.innerHTML = '<div id="server-webhooks-list"></div>';
    renderServerWebhooksList('srv-a', [{
        id: 'wh-1',
        name: 'Deploy Bot',
        channel_id: 'ch-1',
        avatar_url: '',
        require_signed_deliveries: true,
    }]);

    // Non-vacuity: the rendered label really does carry the badge text.
    assert.match(
        document.querySelector('.webhook-item-name')?.textContent || '',
        /Deploy Bot\s+Signed/,
        'the badge is rendered inside .webhook-item-name',
    );

    const prompts = [];
    globalThis.prompt = (label, defaultValue) => {
        prompts.push({ label, defaultValue });
        return null; // dismiss: no PATCH, no confirm
    };

    document.querySelector('.webhook-edit-btn')?.click();

    assert.equal(prompts.length, 1, 'the name prompt is shown once');
    assert.equal(
        prompts[0].defaultValue,
        'Deploy Bot',
        'prefill is the stored name, not the name plus badge',
    );
});
