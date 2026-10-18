import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// The settings modules touch `window` / `document` / `localStorage`, so install
// a DOM before importing them.
const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.CustomEvent = win.CustomEvent;
globalThis.Event = win.Event;

// entry-settings.js loads the ui aggregate (which binds `window.applyTheme`,
// `window.applyAccentColor` and `window.applyLayoutMode` to the canonical
// ui/theme.js writers) before settings/* runs. Reproduce that wiring so the
// regression is pinned against the real bridges, not stubs.
const canonical = await import('../../src/js/ui/theme.js');
window.applyTheme = canonical.applyTheme;
window.applyAccentColor = canonical.applyAccentColor;
window.applyLayoutMode = canonical.applyLayoutMode;

const { applyTheme, applyAccentColor, applyLayoutMode, syncSettingToCloud } =
    await import('../../src/js/settings/utils.js');
const { flushPendingSettingSyncs } = await import('../../src/js/ui/theme.js');

/**
 * Install a PlexiAPI spy and return the list of key-value writes it records.
 * @returns {Array<[string, *]>}
 */
function captureCloudWrites() {
    const writes = [];
    win.PlexiAPI = {
        setSetting(key, value) {
            writes.push([key, value]);
            return Promise.resolve({ success: true });
        },
        updateMessagingSettings() {
            return Promise.resolve({ success: true });
        },
    };
    return writes;
}

function settle() {
    return new Promise((resolve) => {
        setTimeout(resolve, 5);
    });
}

// The settings/utils.js wrappers document their second parameter as `save`
// (mirror to localStorage), but the window bridge's second parameter is
// `syncToCloud`. Forwarding it made every local apply -- loading the saved
// theme, applying the server copy, reverting after a refused write -- write the
// value back to the cloud.
test('local theme/accent/layout applies never reach the cloud writer', async () => {
    const writes = captureCloudWrites();

    applyTheme('dark', true);
    applyAccentColor('#123456', true);
    applyLayoutMode('classic', true);
    flushPendingSettingSyncs();
    await settle();

    assert.deepEqual(writes, [], 'a local apply must not queue a cloud write');
});

test('local applies still update the DOM and localStorage', () => {
    captureCloudWrites();
    win.localStorage.clear();

    applyTheme('dark');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'dark');
    assert.equal(win.localStorage.getItem('plexichat-theme'), 'dark');

    applyAccentColor('#123456');
    assert.equal(win.localStorage.getItem('plexichat-accent'), '#123456');

    applyLayoutMode('classic');
    assert.equal(document.documentElement.getAttribute('data-layout-mode'), 'classic');
    assert.equal(win.localStorage.getItem('plexichat-layout-mode'), 'classic');
});

// The fix must not disable cloud writes altogether: the canonical awaited
// writer is still the one path every settings surface uses.
test('the explicit canonical writer still syncs to the cloud', async () => {
    const writes = captureCloudWrites();

    syncSettingToCloud('theme', 'dark');
    flushPendingSettingSyncs();
    await settle();

    assert.deepEqual(writes, [['theme', 'dark']]);
});
