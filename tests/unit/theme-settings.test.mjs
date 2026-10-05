import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { settingFlag } from '../../src/js/ui/theme.js';

const here = dirname(fileURLToPath(import.meta.url));
const themeJs = readFileSync(join(here, '../../src/js/ui/theme.js'), 'utf8');
// theme-init.js lives in public/js (not src/js): it must be a classic
// parser-blocking script so the theme applies before first paint, and Vite
// does not emit non-module <script src> tags from the HTML entries.
const themeInitJs = readFileSync(join(here, '../../public/js/theme-init.js'), 'utf8');
const themeConfigJs = readFileSync(
    join(here, '../../src/js/modules/settings/theme-config.js'),
    'utf8'
);

test('F7: settingFlag coerces string flags', () => {
    assert.equal(settingFlag('true'), true);
    assert.equal(settingFlag('false'), false);
});

test('F7: settingFlag accepts real booleans from structured endpoints', () => {
    assert.equal(settingFlag(true), true);
    assert.equal(settingFlag(false), false);
});

test('F7: settingFlag treats anything else as falsy, not truthy', () => {
    assert.equal(settingFlag(undefined), false);
    assert.equal(settingFlag(null), false);
    assert.equal(settingFlag(0), false);
    assert.equal(settingFlag(1), false);
});

test('F7: cloud settings loader uses settingFlag, not ===', () => {
    assert.ok(
        themeJs.includes("settingFlag(settings.compact_mode)"),
        'compact_mode must go through settingFlag'
    );
    assert.ok(
        themeJs.includes("settingFlag(settings.always_show_timestamps)"),
        'always_show_timestamps must go through settingFlag'
    );
    assert.ok(
        !themeJs.includes("settings.compact_mode === 'true'"),
        'stale string-only comparison must be gone'
    );
});

test('F8: ui/theme.js fallback accent matches theme-init DEFAULT_ACCENT', () => {
    const declared = themeInitJs.match(/DEFAULT_ACCENT\s*=\s*'(#[0-9a-fA-F]{6})'/);
    assert.ok(declared, 'theme-init.js must declare DEFAULT_ACCENT');
    const canonical = declared[1].toLowerCase();

    const fallback = themeJs.match(/getDefaultAccent\(\)\) \|\| '(#[0-9a-fA-F]{6})'/);
    assert.ok(fallback, 'ui/theme.js must derive its fallback from PlexiTheme');
    assert.equal(
        fallback[1].toLowerCase(),
        canonical,
        'ui/theme.js fallback accent drifted from theme-init.js'
    );
});

test('F8: theme-config.js fallbacks match theme-init defaults', () => {
    const accent = themeInitJs.match(/DEFAULT_ACCENT\s*=\s*'(#[0-9a-fA-F]{6})'/);
    const theme = themeInitJs.match(/DEFAULT_THEME\s*=\s*'(\w+)'/);
    assert.ok(accent && theme, 'theme-init.js must declare both defaults');

    assert.ok(
        themeConfigJs.includes("window.PlexiTheme?.getDefaultAccent?.()"),
        'theme-config.js must read the accent default from PlexiTheme'
    );
    assert.ok(
        themeConfigJs.includes("window.PlexiTheme?.getDefaultTheme?.()"),
        'theme-config.js must read the theme default from PlexiTheme'
    );
    assert.ok(
        !themeConfigJs.includes("'#00e6b3'") && !themeConfigJs.includes("|| 'dark'"),
        'hardcoded divergent defaults must be gone'
    );
});

test('F10: messaging settings use the published window.AppState guard', () => {
    assert.ok(
        themeJs.includes('window.AppState'),
        'loadCloudSettings must reference window.AppState explicitly'
    );
    // The bare-global assignment must be gone: an unguarded `AppState.` read
    // inside loadCloudSettings throws when state.js has not run yet.
    const cloudBlock = themeJs.slice(
        themeJs.indexOf('export async function loadCloudSettings'),
        themeJs.indexOf('export function syncSettingToCloud') > 0
            ? themeJs.indexOf('export function syncSettingToCloud')
            : undefined
    );
    assert.ok(cloudBlock.includes('const appState ='), 'guard variable present');
    assert.ok(
        !/\bAppState\.messagingSettings\s*=/.test(cloudBlock),
        'bare AppState assignment must be replaced by the guarded one'
    );
});
