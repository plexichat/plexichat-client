/**
 * WCAG 4.1.2 regression for the PlexiScript editor file tabs.
 *
 * The file tabs are a segmented control whose selected (open-file) value was
 * mirrored only into the visual `.active` class. Assistive technology saw a
 * row of identically-announced nodes with no `aria-selected`, and the value
 * went stale because renderFileTabs() rebuilds every tab from scratch. This
 * test is a different control from the already-fixed PlexiScript toolbar
 * toggles (line numbers / word wrap / minimap / split editor), which expose
 * `aria-pressed` through toggle-aria.js.
 *
 * Scalar/source attribute assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/plexiscript/project-files.js', import.meta.url),
    'utf8',
);

/** Unique anchored slice of the tab-render function. */
function renderBlock() {
    const start = SRC.indexOf('function renderFileTabs()');
    assert.notEqual(start, -1, 'renderFileTabs() not found');
    const end = SRC.indexOf('function renameFile(', start);
    assert.notEqual(end, -1, 'renderFileTabs() end anchor not found');
    return SRC.slice(start, end);
}

const block = renderBlock();

test('the file-tab container is exposed as a named tablist', () => {
    assert.equal(block.includes('tabs.setAttribute("role", "tablist");'), true,
        'the container must declare role=tablist');
    assert.equal(block.includes('tabs.setAttribute("aria-label", "Open files");'), true,
        'the tablist needs an accessible name');
});

test('each file tab is exposed as a tab with aria-selected', () => {
    assert.equal(block.includes('tab.setAttribute("role", "tab");'), true,
        'each tab must declare role=tab');
    assert.equal(block.includes('tab.setAttribute("aria-selected", active ? "true" : "false");'), true,
        'each tab must mirror its active state into aria-selected');
});

test('the aria-selected value is derived from the same boolean as the .active class', () => {
    assert.equal(block.includes('var active = file.id === state.activeFileId;'), true,
        'one shared active boolean must drive both class and ARIA');
    assert.equal(block.includes('tab.className = "plexiscript-file-tab" + (active ? " active" : "");'), true,
        'the visual class must use that same boolean');
    assert.equal(block.includes('(file.id === state.activeFileId ? " active" : "")'), false,
        'no class-only path may remain');
});

test('there is exactly one aria-selected write and no aria-pressed on this control', () => {
    assert.equal((block.match(/setAttribute\("aria-selected"/g) || []).length, 1,
        'exactly one aria-selected write per rendered tab');
    assert.equal(block.includes('aria-pressed'), false,
        'file tabs use tab semantics (aria-selected), not toggle-button semantics');
});
