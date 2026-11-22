// Regression: the forward, onboarding, push-settings and scheduled-message
// modals (plus the shared loading block) interpolated server-controlled data
// into `innerHTML` templates through the mutable `window.escapeHtml` /
// `window.escapeAttribute` bridges. Those bridges are plain writable globals;
// a page script or DOM clobbering can replace them with identity functions,
// turning every one of those templates into a stored-XSS sink. Each renderer
// now uses a statically imported escaper (the loading block uses the safe
// helper already defined in its own module).
//
// The bridges are deliberately clobbered with identity functions *before* the
// modules are imported, so any renderer that still reaches through them injects
// raw markup and fails. The non-vacuous test below proves the clobber took.
// Payloads use inert elements/attributes (no external resource loads) so a
// regression fails as an assertion instead of stalling happy-dom's loader.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

// A real origin is required by other helpers reachable through these imports.
const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// --- Tampered bridges: identity functions. ---
const identity = (v) => String(v ?? '');
window.escapeHtml = identity;
window.escapeAttribute = identity;
window.sanitizeUrl = identity;

const MARKUP_PAYLOAD = '<b class="pwned">PWNED</b>';
const ATTR_PAYLOAD = 'a" data-pwned="1';

globalThis.showToast = () => {};
window.showToast = globalThis.showToast;
globalThis.confirm = () => true;
window.confirm = globalThis.confirm;

globalThis.PlexiAPI = {
    // forward.js
    getDMChannels: async () => [{ id: ATTR_PAYLOAD, name: MARKUP_PAYLOAD }],
    forwardMessage: async () => ({}),
    // onboarding.js
    listOnboardingPresets: async () => ({
        presets: [{ key: ATTR_PAYLOAD, name: MARKUP_PAYLOAD, description: MARKUP_PAYLOAD }],
    }),
    applyOnboardingPreset: async () => ({}),
    // push.js
    listPushTokens: async () => ({
        tokens: [{
            id: ATTR_PAYLOAD,
            platform: MARKUP_PAYLOAD,
            token_hint: MARKUP_PAYLOAD,
        }],
    }),
    // scheduled.js
    listScheduledMessages: async () => ({
        scheduled_messages: [{ id: ATTR_PAYLOAD, content: MARKUP_PAYLOAD, scheduled_at: 1718452800000 }],
    }),
};
window.PlexiAPI = globalThis.PlexiAPI;

globalThis.AppState = {
    currentChannel: { id: 'chan-1' },
    servers: [{ id: 'srv-1', name: MARKUP_PAYLOAD }],
    channels: { 'srv-1': [{ id: ATTR_PAYLOAD, channel_type: 'text', name: MARKUP_PAYLOAD }] },
};
window.AppState = globalThis.AppState;

// push.js uses the shared loading-block helper as a bare global (the classic
// script surface installs it). Provide the real implementation here.
const { renderLoadingBlock } = await import('../../src/js/features/utils.js');
globalThis.renderLoadingBlock = renderLoadingBlock;

const forward = await import('../../src/js/features/forward.js');
const onboarding = await import('../../src/js/features/onboarding.js');
const push = await import('../../src/js/features/push.js');
const scheduled = await import('../../src/js/features/scheduled.js');

test('the escape bridges are genuinely clobbered (non-vacuous)', () => {
    assert.equal(window.escapeHtml(MARKUP_PAYLOAD), MARKUP_PAYLOAD);
    assert.equal(window.escapeAttribute(MARKUP_PAYLOAD), MARKUP_PAYLOAD);
});

test('forward modal escapes the preview and the target options', async () => {
    await forward.showForwardModal({ id: 'm1', author_username: MARKUP_PAYLOAD, content: MARKUP_PAYLOAD });

    const preview = document.getElementById('forward-preview');
    assert.ok(preview, 'forward preview rendered');
    assert.equal(preview.querySelectorAll('.pwned').length, 0, 'author did not become markup');
    assert.match(preview.textContent, /<b class="pwned">/, 'hostile text survives literally');

    const select = document.getElementById('forward-target');
    assert.ok(select, 'target select rendered');
    assert.equal(select.querySelectorAll('[data-pwned]').length, 0, 'channel id cannot break out of value');
    assert.match(select.textContent, /<b class="pwned">/, 'channel/recipient names survive literally');
});

test('onboarding presets escape keys, names and descriptions', async () => {
    await onboarding.showOnboardingPresets('srv-1');

    const grid = document.getElementById('onboarding-presets-grid');
    assert.ok(grid, 'preset grid rendered');
    assert.equal(grid.querySelectorAll('.pwned').length, 0, 'preset name did not become markup');
    const card = grid.querySelector('.feature-preset-card');
    assert.ok(card, 'preset card rendered');
    assert.equal(card.getAttribute('data-pwned'), null, 'key cannot break out of data-preset');
    const apply = grid.querySelector('.feature-apply-preset-btn');
    assert.equal(apply.getAttribute('data-pwned'), null, 'key cannot break out of the button attribute');
    assert.match(grid.textContent, /<b class="pwned">/, 'preset name survives as literal text');
});

test('scheduled messages escape ids and bodies', async () => {
    await scheduled.showScheduledMessagesModal();

    const list = document.getElementById('scheduled-messages-list');
    assert.ok(list, 'scheduled list rendered');
    assert.equal(list.querySelectorAll('.pwned').length, 0, 'body did not become markup');
    const item = list.querySelector('.feature-list-item');
    assert.ok(item, 'scheduled row rendered');
    assert.equal(item.getAttribute('data-pwned'), null, 'id cannot break out of data-scheduled-id');
    const remove = list.querySelector('.feature-item-remove');
    assert.equal(remove.getAttribute('data-pwned'), null, 'remove button attribute is intact');
    assert.match(list.querySelector('.feature-item-title').textContent, /<b class="pwned">/, 'body survives literally');
});

test('push settings escape device labels and token ids', async () => {
    await push.showPushSettingsModal();

    const devices = document.getElementById('push-devices-list');
    assert.ok(devices, 'devices list rendered');
    assert.equal(devices.querySelectorAll('[data-pwned]').length, 0, 'token id cannot break out of data-token-id');
    const remove = devices.querySelector('.unregister-device-btn');
    assert.ok(remove, 'remove button rendered');
    assert.equal(remove.getAttribute('data-pwned'), null, 'remove button attribute is intact');
    assert.match(devices.textContent, /<b class="pwned">/, 'platform/hint survive as literal text');
});

test('the shared loading block escapes with its own helper, not the bridge', () => {
    const html = renderLoadingBlock(MARKUP_PAYLOAD);
    assert.doesNotMatch(html, /<b class="pwned">/, 'payload markup is escaped, not injected');
    assert.match(html, /&lt;b/, 'the angle bracket is entity-encoded');
    const probe = document.createElement('div');
    probe.innerHTML = html;
    assert.equal(probe.querySelectorAll('.pwned').length, 0, 'no injected element was created');
});

test('the renderers never call the mutable window escape bridges', () => {
    const files = {
        'features/forward.js': /import \{ escapeHtml \} from ['"]\.\.\/ui\/sanitize\.js['"]/,
        'features/onboarding.js': /import \{ escapeAttribute, escapeHtml \} from ['"]\.\.\/ui\/sanitize\.js['"]/,
        'features/push.js': /import \{ escapeAttribute, escapeHtml \} from ['"]\.\.\/ui\/sanitize\.js['"]/,
        'features/scheduled.js': /import \{ escapeAttribute, escapeHtml \} from ['"]\.\.\/ui\/sanitize\.js['"]/,
    };
    for (const [file, importPattern] of Object.entries(files)) {
        const source = fs.readFileSync(new URL(`../../src/js/${file}`, import.meta.url), 'utf8');
        assert.match(source, importPattern, `${file} imports the static escapers`);
        assert.doesNotMatch(source, /window\.escapeHtml\s*\(/, `${file} must not call the mutable escapeHtml bridge`);
        assert.doesNotMatch(source, /window\.escapeAttribute\s*\(/, `${file} must not call the mutable escapeAttribute bridge`);
    }
    const utils = fs.readFileSync(new URL('../../src/js/features/utils.js', import.meta.url), 'utf8');
    assert.doesNotMatch(utils, /window\.escapeHtml\s*\(/, 'the loading block must not call the mutable bridge');
});
