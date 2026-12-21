// UX regression: the Stash home painted "No matching Stash items" even when
// the vault was empty, and always offered Upload -- even when a search query,
// a filter-bar predicate or a collection scope was what emptied the list. The
// shared PlexiStash empty-state panel already models the two variants (empty
// vault -> Upload files, no matches -> Clear search) and is a role="status"
// region, but the launcher home never used it. Assertions are scalar/attribute
// (text, data attributes, roles, row counts) -- no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const win = new Window({ url: 'https://app.example/suite' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: win.navigator, configurable: true });
globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
globalThis.cancelAnimationFrame = () => {};
// Node ships its own Event classes; happy-dom's EventTarget only accepts the
// window's own constructors, so the dashboard's CustomEvent dispatch needs
// these shims.
globalThis.CustomEvent = win.CustomEvent;
globalThis.Event = win.Event;

globalThis.fetch = async (url) => {
    const target = String(url);
    const body = target.includes('/collections')
        ? { collections: [] }
        : { items: [], total: 0 };
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
    });
};

document.body.innerHTML =
    '<input id="plexisuite-search" type="search">' +
    '<div id="plexisuite-recent-grid"></div>' +
    '<div id="plexisuite-recent-status"></div>';

const { state } = await import('../../src/js/suite/launcher/state.js');
const { renderDomainItems } = await import('../../src/js/suite/launcher/domain-items.js');
const { getFilters, setFilters } = await import('../../src/js/suite/launcher/filter-bar.js');

const grid = () => document.getElementById('plexisuite-recent-grid');
const search = () => document.getElementById('plexisuite-search');
const emptyPanel = () => grid().querySelector('.plexistash-empty');

function reset() {
    setFilters('plexistash', {});
    state.stashFilter = { scope: '', pinned: false, collectionId: null, serverId: '' };
    search().value = '';
    grid().innerHTML = '';
}

test('an empty vault shows the vault-empty panel with an Upload files action', () => {
    reset();
    renderDomainItems('plexistash', []);
    const panel = emptyPanel();
    assert.ok(panel, 'empty Stash home renders an empty-state panel');
    assert.equal(panel.dataset.stashEmpty, 'no-items', 'empty vault uses the no-items variant');
    assert.equal(panel.getAttribute('role'), 'status', 'panel is announced to assistive tech');
    assert.match(String(panel.textContent), /Your Stash is empty/);
    assert.match(String(panel.textContent), /Upload files/);
    assert.equal(grid().querySelector('.plexistash-empty-no-results'), null,
        'an empty vault is not described as a filtered no-match');
});

test('a filter that empties the list shows the no-results panel, not the empty vault', () => {
    reset();
    setFilters('plexistash', { pinned: true });
    renderDomainItems('plexistash', []);
    const panel = emptyPanel();
    assert.ok(panel);
    assert.equal(panel.dataset.stashEmpty, 'no-results', 'active filter uses the no-results variant');
    assert.match(String(panel.textContent), /No matching files/);
    assert.match(String(panel.textContent), /Clear search/);
});

test('a search query that empties the list echoes the query in the no-results panel', () => {
    reset();
    search().value = 'quarterly report';
    renderDomainItems('plexistash', []);
    const panel = emptyPanel();
    assert.equal(panel?.dataset.stashEmpty, 'no-results');
    const queryLine = panel.querySelector('.plexistash-empty-query');
    assert.ok(queryLine, 'the unmatched query is shown');
    assert.match(String(queryLine.textContent), /quarterly report/);
});

test('a collection scope that empties the list is treated as filtered', () => {
    reset();
    state.stashFilter = { scope: '', pinned: false, collectionId: 'c1', serverId: '' };
    renderDomainItems('plexistash', []);
    assert.equal(emptyPanel()?.dataset.stashEmpty, 'no-results');
});

test('Clear search resets the filter bar and the search field before reloading', () => {
    reset();
    setFilters('plexistash', { type: 'file' });
    search().value = 'draft';
    renderDomainItems('plexistash', []);
    const action = emptyPanel().querySelector('.plexistash-empty-action');
    assert.equal(action?.textContent, 'Clear search');
    action.click();
    assert.equal(search().value, '', 'search field cleared');
    assert.equal(getFilters('plexistash').type, '', 'filter bar reset');
    assert.equal(state.stashFilter.collectionId, null);
    assert.equal(state.stashFilter.scope, '');
});
