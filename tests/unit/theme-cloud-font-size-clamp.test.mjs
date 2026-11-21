// Regression: server-supplied `font_size` from the cloud-settings endpoint
// must be clamped before it reaches the --font-size-base CSS custom property
// or localStorage, on BOTH settings surfaces.
//
// The settings-page loader (settings/account/cloud-settings.js) already runs
// the value through normalizeFontSize(). The main-app loader (ui/theme.js
// loadCloudSettings, wired from app/init.js) did not: a poisoned value such as
// `999999` was applied verbatim to `font-size: var(--font-size-base)`, blowing
// up the layout, and `14px; color:red` was persisted as a CSS payload.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const { loadCloudSettings } = await import('../../src/js/ui/theme.js');

async function loadWithFontSize(fontSize) {
    localStorage.clear();
    document.documentElement.style.removeProperty('--font-size-base');
    window.PlexiAPI = {
        getSettings: async () => ({ settings: { font_size: fontSize } }),
        // Skip the messaging-settings branch; it is unrelated to this test.
        getMessagingSettings: async () => ({ error: new Error('skip') }),
    };
    await loadCloudSettings();
    return {
        css: document.documentElement.style.getPropertyValue('--font-size-base'),
        stored: localStorage.getItem('plexichat-font-size'),
    };
}

test('main-app cloud loader clamps an oversized server font_size to 20px', async () => {
    const { css, stored } = await loadWithFontSize('999999');
    assert.equal(css, '20px', 'oversized value must never reach the CSS custom property verbatim');
    assert.equal(stored, '20', 'oversized value must not be persisted verbatim');
});

test('main-app cloud loader falls back on a CSS-injection font_size', async () => {
    const { css, stored } = await loadWithFontSize('14px; color:red');
    assert.equal(css, '14px', 'a CSS payload must fall back to the safe default');
    assert.equal(stored, '14', 'a CSS payload must not be persisted');
});

test('main-app cloud loader still applies a valid in-range font_size', async () => {
    const { css, stored } = await loadWithFontSize('16');
    assert.equal(css, '16px', 'a valid value must still be applied');
    assert.equal(stored, '16', 'a valid value must still be persisted');
    assert.equal(css === '16px' && stored === '16', true);
});
