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

const { renderFeedItems } = await import('../../src/js/suite/launcher/home-view.js');

test('renderFeedItems clears stale aria-busy once a populated feed finishes rendering', () => {
    const grid = document.createElement('div');
    grid.id = 'plexisuite-pinned-grid';
    // Both suite.html and app.html ship this grid hardcoded to aria-busy=true.
    grid.setAttribute('aria-busy', 'true');
    const status = document.createElement('span');
    document.body.append(grid, status);
    renderFeedItems([{ id: 'f1', title: 'Feed 1' }], grid, status, 'empty', 'detail');
    assert.equal(grid.querySelectorAll('.plexisuite-feed-card').length, 1);
    assert.equal(grid.getAttribute('aria-busy'), 'false');
});

test('renderFeedItems clears stale aria-busy when a feed renders its empty state', () => {
    const grid = document.createElement('div');
    grid.id = 'plexisuite-activity-grid';
    grid.setAttribute('aria-busy', 'true');
    const status = document.createElement('span');
    document.body.append(grid, status);
    renderFeedItems([], grid, status, 'empty', 'detail');
    assert.equal(grid.querySelectorAll('.plexisuite-empty-state').length, 1);
    assert.equal(grid.getAttribute('aria-busy'), 'false');
});
