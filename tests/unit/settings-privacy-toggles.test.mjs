import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// The settings modules touch `window` / `document` / `localStorage`, so install
// a DOM before importing them.
const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const { PlexiAPI } = await import('../../src/js/api.js');
const { setupPrivacyToggles } = await import('../../src/js/settings/privacy/toggles.js');
// The key-value toggles go through the debounced writer in ui/theme.js; the
// tests flush the pending write instead of waiting out the 1s debounce.
const { flushPendingSettingSyncs } = await import('../../src/js/ui/theme.js');

function makeToggle(id, checked) {
    document.body.innerHTML = '';
    const el = document.createElement('input');
    el.type = 'checkbox';
    el.id = id;
    el.checked = checked;
    document.body.appendChild(el);
    return el;
}

function captureToasts() {
    const toasts = [];
    win.showToast = (message, type) => toasts.push({ message, type });
    return toasts;
}

function settle() {
    return new Promise((resolve) => {
        setTimeout(resolve, 5);
    });
}

test('a refused read-receipts update reverts the toggle without reporting success', async () => {
    const el = makeToggle('read-receipts', false);
    const toasts = captureToasts();
    PlexiAPI.updateMessagingSettings = async () => ({ error: { message: 'refused' } });

    setupPrivacyToggles();
    el.checked = true;
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
    await settle();

    assert.equal(el.checked, false, 'the toggle reverts to the last saved state');
    assert.ok(toasts.some((t) => t.type === 'error'), 'the failure is surfaced');
    assert.ok(!toasts.some((t) => t.type === 'success'), 'no false success toast');
});

test('an accepted read-receipts update reports success and keeps the toggle', async () => {
    const el = makeToggle('read-receipts', false);
    const toasts = captureToasts();
    PlexiAPI.updateMessagingSettings = async () => ({ success: true });

    setupPrivacyToggles();
    el.checked = true;
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
    await settle();

    assert.equal(el.checked, true);
    assert.ok(
        toasts.some((t) => t.type === 'success' && /Read receipts enabled/.test(t.message)),
    );
});

test('every messaging toggle routes its write through the awaited helper', async () => {
    for (const [id, key] of [
        ['typing-indicators', 'typing_indicators_enabled'],
        ['compact-messages', 'compact_messages_enabled'],
    ]) {
        const el = makeToggle(id, false);
        const toasts = captureToasts();
        let written = null;
        PlexiAPI.updateMessagingSettings = async (body) => {
            written = body;
            return { error: { message: 'refused' } };
        };

        setupPrivacyToggles();
        el.checked = true;
        el.dispatchEvent(new win.Event('change', { bubbles: true }));
        await settle();

        assert.ok(written && key in written, `${key} was written`);
        assert.equal(el.checked, false, `${key}: toggle reverted`);
        assert.ok(toasts.some((t) => t.type === 'error'), `${key}: failure surfaced`);
        assert.ok(!toasts.some((t) => t.type === 'success'), `${key}: no false success`);
    }
});

test('a refused allow-dms update reverts the toggle without reporting success', async () => {
    const el = makeToggle('allow-dms', false);
    const toasts = captureToasts();
    let written = null;
    PlexiAPI.updateMessagingSettings = async (body) => {
        written = body;
        return { error: { message: 'refused' } };
    };

    setupPrivacyToggles();
    el.checked = true;
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
    await settle();

    assert.deepEqual(written, { allow_dms_from: 'everyone' }, 'the enum mapping is written');
    assert.equal(el.checked, false, 'the toggle reverts to the last saved state');
    assert.ok(toasts.some((t) => t.type === 'error'), 'the failure is surfaced');
    assert.ok(!toasts.some((t) => t.type === 'success'), 'no false success toast');
});

test('an accepted allow-dms update reports success and keeps the toggle', async () => {
    const el = makeToggle('allow-dms', true);
    const toasts = captureToasts();
    let written = null;
    PlexiAPI.updateMessagingSettings = async (body) => {
        written = body;
        return { success: true };
    };

    setupPrivacyToggles();
    el.checked = false;
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
    await settle();

    assert.deepEqual(written, { allow_dms_from: 'friends' }, 'the enum mapping is written');
    assert.equal(el.checked, false);
    assert.ok(
        toasts.some((t) => t.type === 'success' && /DM settings updated/.test(t.message)),
    );
});

test('a refused compact-messages update also reverts the localStorage mirror', async () => {
    const el = makeToggle('compact-messages', false);
    captureToasts();
    PlexiAPI.updateMessagingSettings = async () => ({ error: { message: 'refused' } });

    setupPrivacyToggles();
    el.checked = true;
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
    await settle();

    assert.equal(
        win.localStorage.getItem('plexichat-compact-messages-enabled'),
        'false',
        'the local mirror reverts so compaction does not silently change',
    );
});

test('a refused allow-friend-requests update reverts the toggle without reporting success', async () => {
    const el = makeToggle('allow-friend-requests', false);
    const toasts = captureToasts();
    win.PlexiAPI = PlexiAPI;
    let written = null;
    PlexiAPI.setSetting = async (key, value) => {
        written = { key, value };
        // A refusal is an authoritative 4xx on the value; without a status the
        // writer cannot tell it apart from a transport failure.
        return { error: { code: 422, message: 'refused' } };
    };

    setupPrivacyToggles();
    el.checked = true;
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
    flushPendingSettingSyncs();
    await settle();

    assert.deepEqual(written, { key: 'allow_friend_requests', value: 'true' });
    assert.equal(el.checked, false, 'the toggle reverts to the last saved state');
    assert.ok(toasts.some((t) => t.type === 'error'), 'the failure is surfaced');
    assert.ok(!toasts.some((t) => t.type === 'success'), 'no false success toast');
});

test('a friend-requests update the server never received keeps the toggle and says so', async () => {
    const el = makeToggle('allow-friend-requests', false);
    const toasts = captureToasts();
    win.PlexiAPI = PlexiAPI;
    PlexiAPI.setSetting = async () => ({ error: { code: 0, message: 'offline' } });

    setupPrivacyToggles();
    el.checked = true;
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
    flushPendingSettingSyncs();
    await settle();

    assert.equal(el.checked, true, 'the applied value survives a transport failure');
    assert.ok(toasts.some((t) => t.type === 'info'), 'the unsynced state is surfaced');
    assert.ok(!toasts.some((t) => t.type === 'success'), 'no false success toast');
});

test('an accepted allow-friend-requests update reports success and keeps the toggle', async () => {
    const el = makeToggle('allow-friend-requests', false);
    const toasts = captureToasts();
    win.PlexiAPI = PlexiAPI;
    PlexiAPI.setSetting = async () => ({ success: true });

    setupPrivacyToggles();
    el.checked = true;
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
    flushPendingSettingSyncs();
    await settle();

    assert.equal(el.checked, true, 'the accepted value is kept');
    assert.ok(
        toasts.some((t) => t.type === 'success' && /Friend request settings updated/.test(t.message)),
    );
});

test('a refused profile-visibility update restores the previous option', async () => {
    document.body.innerHTML = '';
    const sel = document.createElement('select');
    sel.id = 'profile-visibility';
    for (const value of ['everyone', 'friends', 'servers', 'none']) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = value;
        sel.appendChild(option);
    }
    sel.value = 'friends';
    document.body.appendChild(sel);
    const toasts = captureToasts();
    win.PlexiAPI = PlexiAPI;
    PlexiAPI.setSetting = async () => ({ error: { code: 422, message: 'refused' } });

    setupPrivacyToggles();
    sel.value = 'none';
    sel.dispatchEvent(new win.Event('change', { bubbles: true }));
    flushPendingSettingSyncs();
    await settle();

    assert.equal(sel.value, 'friends', 'the select reverts to the last saved option');
    assert.ok(toasts.some((t) => t.type === 'error'), 'the failure is surfaced');
    assert.ok(!toasts.some((t) => t.type === 'success'), 'no false success toast');
});

// ---------------------------------------------------------------------------
// Theme / accent / layout writers (ui/theme.js) and setupDefaultDMSettings
// ---------------------------------------------------------------------------

function makeThemeInputs(theme) {
    document.body.innerHTML = '';
    win.localStorage.setItem('plexichat-theme', theme);
    let selected = null;
    for (const value of ['ocean', 'dark']) {
        const el = document.createElement('input');
        el.type = 'radio';
        el.name = 'theme';
        el.value = value;
        el.checked = value === theme;
        document.body.appendChild(el);
        if (el.checked) selected = el;
    }
    return selected;
}

test('a refused theme update reverts the applied theme and reports the failure', async () => {
    const ocean = makeThemeInputs('ocean');
    const toasts = captureToasts();
    win.PlexiAPI = PlexiAPI;
    PlexiAPI.setSetting = async () => ({ error: { code: 422, message: 'refused' } });
    const { setupTheme } = await import('../../src/js/settings/appearance/index.js');
    setupTheme();

    const dark = document.querySelector('input[name="theme"][value="dark"]');
    dark.checked = true;
    dark.dispatchEvent(new win.Event('change', { bubbles: true }));
    flushPendingSettingSyncs();
    await settle();

    assert.equal(
        document.documentElement.getAttribute('data-theme'),
        'ocean',
        'the theme reverts to the last saved value',
    );
    assert.equal(win.localStorage.getItem('plexichat-theme'), 'ocean');
    assert.equal(ocean.checked, true, 'the radio selection reverts');
    assert.ok(toasts.some((t) => t.type === 'error'), 'the failure is surfaced');
    assert.ok(!toasts.some((t) => t.type === 'success'), 'no false success toast');
});

test('an accepted theme update reports success and keeps the theme', async () => {
    makeThemeInputs('ocean');
    const toasts = captureToasts();
    win.PlexiAPI = PlexiAPI;
    PlexiAPI.setSetting = async () => ({ success: true });
    const { setupTheme } = await import('../../src/js/settings/appearance/index.js');
    setupTheme();

    const dark = document.querySelector('input[name="theme"][value="dark"]');
    dark.checked = true;
    dark.dispatchEvent(new win.Event('change', { bubbles: true }));
    flushPendingSettingSyncs();
    await settle();

    assert.equal(document.documentElement.getAttribute('data-theme'), 'dark');
    assert.equal(win.localStorage.getItem('plexichat-theme'), 'dark');
    assert.ok(
        toasts.some((t) => t.type === 'success' && /Theme updated/.test(t.message)),
        'the accepted write reports success',
    );
});

test('a refused default-dm-behavior update restores the previous option', async () => {
    document.body.innerHTML = '';
    win.localStorage.setItem('plexichat-default-dm-behavior', 'last');
    const sel = document.createElement('select');
    sel.id = 'default-dm-behavior';
    for (const value of ['last', 'fixed']) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = value;
        sel.appendChild(option);
    }
    document.body.appendChild(sel);
    const toasts = captureToasts();
    win.PlexiAPI = PlexiAPI;
    PlexiAPI.setSetting = async () => ({ error: { code: 422, message: 'refused' } });
    const { setupDefaultDMSettings } = await import('../../src/js/settings/privacy/toggles.js');
    setupDefaultDMSettings();

    sel.value = 'fixed';
    sel.dispatchEvent(new win.Event('change', { bubbles: true }));
    flushPendingSettingSyncs();
    await settle();

    assert.equal(sel.value, 'last', 'the select reverts to the last saved option');
    assert.equal(win.localStorage.getItem('plexichat-default-dm-behavior'), 'last');
    assert.ok(toasts.some((t) => t.type === 'error'), 'the failure is surfaced');
    assert.ok(!toasts.some((t) => t.type === 'success'), 'no false success toast');
});
