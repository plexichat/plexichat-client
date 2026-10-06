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
