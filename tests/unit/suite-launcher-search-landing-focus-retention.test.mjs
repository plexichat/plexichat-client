// Regression: the suite launcher's global search (universal home) and the
// Stash/Sum domain-home search are debounced (200/250 ms). A landing wipes
// the results grid with the loading spinner and rebuilds every card
// (setContainerLoading -> showElementLoading innerHTML='', then
// renderRecent / loadDomainHome -> renderDomainItems), so a card the user
// Tabbed onto during the debounce/flight window is detached and keyboard
// focus dumps on <body> -- the same strand the PlexiStash share user-search
// and message-search fixes closed on their surfaces. The landing must
// restore focus to the fresh card for the same item, park focus on the
// launcher search field when the item is gone (no-match) or the landing
// failed (error), and never steal focus from a control outside the grid.
// Scalar/boolean assertions only -- no happy-dom DOM deep-diff.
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

// Swappable responders so each test controls its landing body. Distinct
// query per test keeps the search dedup / request caches from serving a
// previous phase's settled body.
let suiteSearchResponder = () => Promise.resolve(new Response(
    JSON.stringify({ items: [] }),
    { status: 200, headers: { 'content-type': 'application/json' } },
));
let sumResponder = () => Promise.resolve(new Response(
    JSON.stringify({ items: [], total: 0 }),
    { status: 200, headers: { 'content-type': 'application/json' } },
));
const json = (body) => new Response(JSON.stringify(body), {
    status: 200, headers: { 'content-type': 'application/json' },
});
globalThis.fetch = (url) => {
    const target = String(url);
    if (target.includes('/suite/search')) return suiteSearchResponder();
    if (target.includes('/suite/sum/workbooks')) return sumResponder();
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
    { id: 'plexisum', label: 'PlexiSum', icon: 'table', availability: 'available' },
];
const { handleSearch } = await import('../../src/js/suite/launcher/router.js');
const { renderRecent } = await import('../../src/js/suite/launcher/home-view.js');
const { renderDomainItems } = await import('../../src/js/suite/launcher/domain-items.js');

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const searchInput = () => document.getElementById('plexisuite-search');
const grid = () => document.getElementById('plexisuite-recent-grid');
const recentCard = (itemId) => grid().querySelector(`.plexisuite-recent-card[data-item-id="${itemId}"]`);
const domainPrimary = (itemId) => grid()
    .querySelector(`.plexisuite-domain-card[data-item-id="${itemId}"] .plexisuite-card-main`);

// Type `query` (arming the debounced landing), then -- during the
// debounce/flight window -- run `duringWindow` (typically focusing a card
// from the current rendering) before the landing promise settles.
async function searchDuringWindow(query, duringWindow) {
    searchInput().value = query;
    const landing = handleSearch({ target: searchInput() });
    await wait(60);
    duringWindow();
    await landing;
}

const RECENT = [
    { id: 'ra', appId: 'plexisum', title: 'Alpha recent' },
    { id: 'rb', appId: 'plexisum', title: 'Beta recent' },
];

test('a universal success landing restores focus to the fresh card for the focused item', async () => {
    state.activeAppId = null;
    renderRecent(RECENT);
    suiteSearchResponder = () => Promise.resolve(json({ items: RECENT }));
    let oldCard;
    await searchDuringWindow('u1', () => {
        oldCard = recentCard('rb');
        assert.ok(oldCard, 'beta recent card renders before the landing');
        oldCard.focus();
        assert.equal(document.activeElement === oldCard, true, 'beta card focused during the window');
    });
    const fresh = recentCard('rb');
    assert.ok(fresh, 'fresh beta card renders after the landing');
    assert.equal(fresh === oldCard, false, 'landing rebuilt the card nodes');
    assert.equal(oldCard.isConnected, false, 'previous beta node was replaced by the landing');
    assert.equal(document.activeElement === fresh, true,
        'focus restored to the fresh beta card instead of <body>');
});

test('a universal landing without the focused item parks focus on the search field', async () => {
    state.activeAppId = null;
    renderRecent(RECENT);
    suiteSearchResponder = () => Promise.resolve(json({ items: [RECENT[0]] }));
    await searchDuringWindow('u2', () => {
        recentCard('rb').focus();
        assert.equal(document.activeElement === recentCard('rb'), true, 'beta card focused during the window');
    });
    assert.equal(document.activeElement === searchInput(), true,
        'focus parked on the launcher search field, not the detached card or <body>');
});

test('a universal error landing parks focus on the search field', async () => {
    state.activeAppId = null;
    renderRecent(RECENT);
    suiteSearchResponder = () => Promise.resolve(json({ error: { message: 'offline' } }));
    await searchDuringWindow('u3', () => {
        recentCard('rb').focus();
        assert.equal(document.activeElement === recentCard('rb'), true, 'beta card focused during the window');
    });
    assert.ok(grid().querySelector('.plexisuite-inline-error'), 'error state renders');
    assert.equal(document.activeElement === searchInput(), true,
        'focus parked on the launcher search field after the error landing');
});

test('a universal landing never steals focus from a control outside the grid', async () => {
    state.activeAppId = null;
    renderRecent(RECENT);
    suiteSearchResponder = () => Promise.resolve(json({ items: RECENT }));
    const outside = document.getElementById('outside-btn');
    await searchDuringWindow('u4', () => {
        outside.focus();
        assert.equal(document.activeElement === outside, true, 'outside control focused during the window');
    });
    assert.equal(document.activeElement === outside, true,
        'focus stayed outside the grid and was not stolen into the search field');
});

test('a domain debounced landing restores focus to the fresh card primary', async () => {
    state.activeAppId = 'plexisum';
    const local = [
        { id: 'wa', title: 'Alpha wq1', current_revision: 1 },
        { id: 'wb', title: 'Beta wq1', current_revision: 2 },
    ];
    state.sum = { items: local, total: 2, hasMore: false };
    renderDomainItems('plexisum', local, false);
    sumResponder = () => Promise.resolve(json({ items: local, total: 2 }));
    let oldPrimary;
    await searchDuringWindow('wq1', () => {
        oldPrimary = domainPrimary('wb');
        assert.ok(oldPrimary, 'beta workbook primary renders before the landing');
        oldPrimary.focus();
        assert.equal(document.activeElement === oldPrimary, true, 'beta primary focused during the window');
    });
    const fresh = domainPrimary('wb');
    assert.ok(fresh, 'fresh beta primary renders after the landing');
    assert.equal(fresh === oldPrimary, false, 'landing rebuilt the card nodes');
    assert.equal(oldPrimary.isConnected, false, 'previous beta node was replaced by the landing');
    assert.equal(document.activeElement === fresh, true,
        'focus restored to the fresh beta primary instead of <body>');
});

test('a domain landing without the focused workbook parks focus on the search field', async () => {
    state.activeAppId = 'plexisum';
    const local = [
        { id: 'wa', title: 'Alpha wq2', current_revision: 1 },
        { id: 'wb', title: 'Beta wq2', current_revision: 2 },
    ];
    state.sum = { items: local, total: 2, hasMore: false };
    renderDomainItems('plexisum', local, false);
    sumResponder = () => Promise.resolve(json({
        items: [{ id: 'wa', title: 'Alpha wq2', current_revision: 1 }],
        total: 1,
    }));
    await searchDuringWindow('wq2', () => {
        domainPrimary('wb').focus();
        assert.equal(document.activeElement === domainPrimary('wb'), true, 'beta primary focused during the window');
    });
    assert.equal(document.activeElement === searchInput(), true,
        'focus parked on the launcher search field, not the detached card or <body>');
});
