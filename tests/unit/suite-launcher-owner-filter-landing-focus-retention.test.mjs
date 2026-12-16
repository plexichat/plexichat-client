// Regression: the Stash owner filter is a debounced (200 ms) search input
// that lives INSIDE the launcher grid its landing rebuilds. Typing in it
// fires loadDomainHome('plexistash', ..., null); the loading wipe
// (setContainerLoading -> showElementLoading) detaches the very field being
// typed in and the success render rebuilds the filter bar, dumping keyboard
// focus on <body> -- continued typing went nowhere. The universal/domain
// search capture/park/restore fix covered card focus on query landings
// only, so this landing (explicitly left with its old behavior there) kept
// stranding the field itself. The landing must restore focus (and the
// end-of-text caret) to the fresh owner field on success, park on the
// launcher search field on an error landing, and never steal focus the
// user moved to a live control during the flight, nor capture focus that
// was never in the owner field. Scalar/boolean assertions only.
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
globalThis.Event = win.Event;
globalThis.CustomEvent = win.CustomEvent;
globalThis.KeyboardEvent = win.KeyboardEvent;
globalThis.MouseEvent = win.MouseEvent;
globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
globalThis.cancelAnimationFrame = () => {};

const json = (body) => new Response(JSON.stringify(body), {
    status: 200, headers: { 'content-type': 'application/json' },
});
// Swappable items responder so each test controls its landing body. A
// distinct stashFilter.collectionId per test keeps the request-dedup memo
// from serving a previous test's settled body.
let stashItemsResponder = () => Promise.resolve(json({ items: [], total: 0 }));
globalThis.fetch = (url) => {
    const target = String(url);
    if (target.includes('/suite/stash/collections')) return Promise.resolve(json({ collections: [] }));
    if (target.includes('/suite/stash/items')) return stashItemsResponder();
    return Promise.resolve(json({ error: { message: 'nope' } }));
};

document.body.innerHTML =
    '<input id="plexisuite-search" type="search">' +
    '<button id="outside-btn" type="button">Outside</button>' +
    '<h2 id="plexisuite-recent-title"></h2>' +
    '<div id="plexisuite-recent-status"></div>' +
    '<div id="plexisuite-recent-grid"></div>';

const { state } = await import('../../src/js/suite/launcher/state.js');
state.apps = [
    { id: 'plexistash', label: 'PlexiStash', icon: 'vault', availability: 'available' },
];
state.activeAppId = 'plexistash';
const { loadDomainHome } = await import('../../src/js/suite/launcher/domain-view.js');
const { setFilters } = await import('../../src/js/suite/launcher/filter-bar.js');

const ownerInput = () => document.querySelector(
    '.plexisuite-filter-bar input[aria-label="Filter by owner"]',
);
const searchInput = () => document.getElementById('plexisuite-search');
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const ITEMS = [
    { id: 'sa', title: 'Alpha stash', type: 'file', owner: 'alice', created_at: '2026-01-01T00:00:00Z' },
    { id: 'sb', title: 'Beta stash', type: 'file', owner: 'alice', created_at: '2026-01-02T00:00:00Z' },
];

// Render a first landing, then run `duringWindow` (typing into the owner
// field via the same setFilters the filter bar's debounced onChange calls),
// then run the owner-filter landing loadDomainHome itself makes.
async function ownerLanding(collectionId, duringWindow) {
    state.stashFilter.collectionId = collectionId;
    stashItemsResponder = () => Promise.resolve(json({ items: ITEMS, total: 2 }));
    await loadDomainHome('plexistash', null, state.routeGeneration, null);
    const first = ownerInput();
    assert.ok(first, 'owner filter field renders on the stash home');
    duringWindow(first);
    const landing = loadDomainHome('plexistash', null, state.routeGeneration, null);
    await landing;
    return first;
}

test('an owner-filter landing restores focus and caret to the fresh owner field', async () => {
    let oldField;
    await ownerLanding('own-ok', (field) => {
        // Mirror the debounced onChange: filter state carries the typed text.
        setFilters('plexistash', { owner: 'alice', type: '', date: 'any', collection: '', pinned: false });
        field.value = 'alice';
        oldField = field;
        oldField.focus();
        assert.equal(document.activeElement === oldField, true, 'owner field focused before the landing');
    });
    const fresh = ownerInput();
    assert.ok(fresh, 'fresh owner field renders after the landing');
    assert.equal(fresh === oldField, false, 'landing rebuilt the filter bar nodes');
    assert.equal(oldField.isConnected, false, 'previous owner field was replaced by the landing');
    assert.equal(document.activeElement === fresh, true,
        'focus restored to the fresh owner field instead of <body>');
    assert.equal(fresh.value === 'alice', true, 'typed filter text survives the landing');
    assert.equal(fresh.selectionStart === 5, true, 'caret returns to the end of the filter text');
});

test('an owner-filter error landing parks focus on the launcher search field', async () => {
    state.stashFilter.collectionId = 'own-err';
    stashItemsResponder = () => Promise.resolve(json({ items: ITEMS, total: 2 }));
    await loadDomainHome('plexistash', null, state.routeGeneration, null);
    const field = ownerInput();
    assert.ok(field, 'owner filter field renders before the error landing');
    field.focus();
    assert.equal(document.activeElement === field, true, 'owner field focused before the landing');
    stashItemsResponder = () => Promise.resolve(json({ error: { message: 'offline' } }));
    await loadDomainHome('plexistash', null, state.routeGeneration, null);
    assert.equal(document.querySelector('.plexisuite-inline-error') !== null, true, 'error state renders');
    assert.equal(document.activeElement === searchInput(), true,
        'focus parked on the launcher search field, not the detached field or <body>');
});

test('an owner-filter landing never steals focus moved outside during the flight', async () => {
    state.stashFilter.collectionId = 'own-steal';
    stashItemsResponder = () => Promise.resolve(json({ items: ITEMS, total: 2 }));
    await loadDomainHome('plexistash', null, state.routeGeneration, null);
    const field = ownerInput();
    assert.ok(field, 'owner filter field renders before the landing');
    field.focus();
    assert.equal(document.activeElement === field, true, 'owner field focused before the landing');
    // Hold the items response open so focus can move mid-flight.
    let release;
    stashItemsResponder = () => new Promise((resolve) => {
        release = () => resolve(json({ items: ITEMS, total: 2 }));
    });
    const landing = loadDomainHome('plexistash', null, state.routeGeneration, null);
    await wait(60);
    const outside = document.getElementById('outside-btn');
    outside.focus();
    assert.equal(document.activeElement === outside, true, 'outside control focused during the flight');
    release();
    await landing;
    assert.equal(document.activeElement === outside, true,
        'focus stayed where the user moved it; the landing did not steal it back');
});

test('a landing never captures focus that was outside the owner field', async () => {
    const first = await ownerLanding('own-out', () => {});
    assert.ok(first, 'owner filter field renders');
    searchInput().focus();
    assert.equal(document.activeElement === searchInput(), true, 'launcher search focused before the landing');
    state.stashFilter.collectionId = 'own-out-2';
    await loadDomainHome('plexistash', null, state.routeGeneration, null);
    assert.equal(document.activeElement === searchInput(), true,
        'focus stayed on the launcher search field and was not pulled into the owner field');
});
