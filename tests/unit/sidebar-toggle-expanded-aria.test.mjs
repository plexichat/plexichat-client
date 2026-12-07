// Regression: the channel-sidebar collapse button carried only a `.collapsed`
// icon class, so screen readers announced the same static "Collapse sidebar"
// name in both states with no indication of whether the sidebar was open or
// compacted. The button must expose a stable disclosure state via
// aria-expanded, synced wherever the sidebar's compact state is applied.
// Scalar/attribute source assertions only -- no DOM instantiation/diffing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');
const theme = readFileSync(new URL('../../src/js/ui/theme.js', import.meta.url), 'utf8');

function toggleButton(src) {
    const m = src.match(/<button\b[^>]*\bid="sidebar-toggle-btn"[^>]*>/i);
    return m ? m[0] : '';
}

test('sidebar toggle ships an initial aria-expanded state', () => {
    const btn = toggleButton(html);
    assert.ok(btn, 'expected #sidebar-toggle-btn in app.html');
    assert.match(btn, /\baria-expanded="true"/,
        'the button must expose an expanded state before JS runs');
    assert.match(btn, /\baria-label="Collapse sidebar"/,
        'the existing accessible name must be preserved');
});

test('sidebar toggle syncs aria-expanded from the compact state', () => {
    assert.match(theme, /function syncSidebarToggleState\s*\(/,
        'a single state-sync helper must own the disclosure state');
    assert.match(theme, /toggleBtn\.setAttribute\(\s*['"]aria-expanded['"]\s*,\s*collapsed\s*\?\s*['"]false['"]\s*:\s*['"]true['"]\s*\)/,
        'aria-expanded must be derived from the sidebar compact class');
});

test('sidebar toggle syncs state on restore, click, mobile and disabled paths', () => {
    const calls = theme.match(/syncSidebarToggleState\(toggleBtn,\s*channelSidebar\);/g) || [];
    assert.ok(calls.length >= 4,
        `expected the state sync on all four paths, found ${calls.length}`);
    assert.match(theme, /toggleBtn\.onclick[\s\S]*?syncSidebarToggleState\(toggleBtn,\s*channelSidebar\);/,
        'the click handler must update aria-expanded');
});
