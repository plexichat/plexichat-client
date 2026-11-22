import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const {
    MAX_HOME_ITEMS,
    renderRecent,
    renderFeedItems,
} = await import('../../src/js/suite/launcher/home-view.js');

test('renderRecent caps the number of mounted cards', () => {
    const grid = document.createElement('div');
    grid.id = 'plexisuite-recent-grid';
    document.body.appendChild(grid);
    const items = Array.from({ length: MAX_HOME_ITEMS * 3 }, (_, i) => ({
        id: `i${i}`, appId: 'plexisum', title: `Item ${i}`,
    }));
    renderRecent(items);
    assert.equal(grid.querySelectorAll('.plexisuite-recent-card').length, MAX_HOME_ITEMS);
});

test('renderFeedItems caps the number of mounted cards', () => {
    const grid = document.createElement('div');
    const status = document.createElement('span');
    document.body.append(grid, status);
    const items = Array.from({ length: MAX_HOME_ITEMS * 3 }, (_, i) => ({
        id: `f${i}`, title: `Feed ${i}`,
    }));
    renderFeedItems(items, grid, status, 'empty', 'detail');
    assert.equal(grid.querySelectorAll('.plexisuite-feed-card').length, MAX_HOME_ITEMS);
    assert.equal(status.textContent, `${MAX_HOME_ITEMS} items`);
});
