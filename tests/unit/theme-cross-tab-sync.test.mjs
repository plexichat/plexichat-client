// Cross-tab appearance changes reach an already-open tab only as `storage`
// events. Nothing listened for theme/accent events, so changing the theme in
// the settings tab left the app tab on the old look until a reload. The
// listener must apply the value locally (like any other local apply) and must
// not clobber a value this tab still has queued for the cloud.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.CustomEvent = win.CustomEvent;
globalThis.Event = win.Event;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Node = win.Node;
win.showToast = () => {};

// The canonical accent writer delegates to PlexiTheme (installed by
// theme-init.js on every real page); provide the same minimal bridge so the
// applied CSS variable is observable.
win.PlexiTheme = {
    applyAccentVariables(color) {
        win.document.documentElement.style.setProperty('--accent-color', color);
        return color;
    },
};

const theme = await import('../../src/js/ui/theme.js');

/** Build the event the browser fires in the *other* tabs. */
function storageEvent(key, newValue) {
    return new win.StorageEvent('storage', { key, newValue });
}

function settle() {
    return new Promise((resolve) => {
        setTimeout(resolve, 5);
    });
}

test('a theme change from another tab is applied without a reload', () => {
    win.localStorage.setItem('plexichat-theme', 'dark');
    win.dispatchEvent(storageEvent('plexichat-theme', 'dark'));

    assert.equal(document.documentElement.getAttribute('data-theme'), 'dark');
});

test('an accent change from another tab is applied to the CSS variables', () => {
    win.localStorage.setItem('plexichat-accent', '#123456');
    win.dispatchEvent(storageEvent('plexichat-accent', '#123456'));

    assert.equal(
        document.documentElement.style.getPropertyValue('--accent-color'),
        '#123456',
    );
});

test('a layout change from another tab is applied to the document', () => {
    win.localStorage.setItem('plexichat-layout-mode', 'classic');
    win.dispatchEvent(storageEvent('plexichat-layout-mode', 'classic'));

    assert.equal(document.documentElement.getAttribute('data-layout-mode'), 'classic');
    assert.equal(document.body.dataset.layoutMode, 'classic');
    assert.equal(document.body.classList.contains('layout-classic'), true);
});

test('unrelated keys, removals and clear() are ignored', () => {
    document.documentElement.setAttribute('data-theme', 'forest');

    win.dispatchEvent(storageEvent('plexichat-font-size', '20'));
    win.dispatchEvent(storageEvent('plexichat-theme', null));
    win.dispatchEvent(storageEvent('plexichat-theme', ''));
    win.dispatchEvent(storageEvent(null, null));

    assert.equal(document.documentElement.getAttribute('data-theme'), 'forest');
});

test('a cross-tab apply never echoes back to the cloud', async () => {
    const writes = [];
    win.PlexiAPI = {
        setSetting(key, value) {
            writes.push([key, value]);
            return Promise.resolve({ success: true });
        },
    };
    win.localStorage.setItem('plexichat-theme', 'midnight');

    win.dispatchEvent(storageEvent('plexichat-theme', 'midnight'));
    theme.flushPendingSettingSyncs();
    await settle();

    assert.deepEqual(writes, []);
});

test('a storage event does not clobber this tab\'s queued cloud write', async () => {
    const writes = [];
    win.PlexiAPI = {
        setSetting(key, value) {
            writes.push([key, value]);
            return Promise.resolve({ success: true });
        },
    };
    win.localStorage.setItem('plexichat-theme', 'light');
    theme.applyTheme('light');
    theme.syncSettingToCloud('theme', 'light');

    // The other tab persisted a different value before this tab's debounce ran.
    win.dispatchEvent(storageEvent('plexichat-theme', 'dark'));
    assert.equal(document.documentElement.getAttribute('data-theme'), 'light');

    theme.flushPendingSettingSyncs();
    await settle();
    assert.deepEqual(writes, [['theme', 'light']]);
});
