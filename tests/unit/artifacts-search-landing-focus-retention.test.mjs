// Regression: the artifacts pane search is debounced (150 ms) and its
// landing rebuilds every card (renderList -> listEl.innerHTML="" + fresh
// <button class="artifact-card" data-artifact-id> nodes). A card Tabbed
// onto during the debounce window is detached at landing and focus dumps
// on <body>. The async load landing strands focus the same way: it wipes
// the list with "Loading artifacts..." before the fetch and repaints on
// success/error/catch. The landing must restore focus to the fresh card
// for the same artifact on success, park focus on #artifacts-search when
// the focused card is gone (no-match) or the load failed (error), and
// never steal focus the user moved to a live control outside the list.
// Scalar/boolean assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { ArtifactsPane } = await import('../../src/js/artifacts.js');

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const ALL_ITEMS = [
    { id: 'a1', artifact_type: 'upload', title: 'Alpha report', summary: 'first', created_at: 3 },
    { id: 'a2', artifact_type: 'upload', title: 'Beta report', summary: 'second', created_at: 2 },
    { id: 'a3', artifact_type: 'sum', title: 'Alpha sheet', summary: 'third', created_at: 1 },
];

let getArtifactsStub = async () => ({ items: ALL_ITEMS.map((item) => ({ ...item })) });

async function setup() {
    document.body.innerHTML = `
        <button id="artifacts-toggle-btn"></button>
        <button id="outside-btn" type="button">Outside</button>
        <div id="artifacts-pane" class="hidden">
            <div id="artifacts-capability-notice"></div>
            <div class="artifacts-type-filter" id="artifacts-type-filter"></div>
            <div class="artifacts-search-row">
                <input type="text" id="artifacts-search" class="form-input"
                       placeholder="Search title or summary" aria-label="Search artifacts" />
                <button type="button" id="artifacts-search-clear"
                        class="icon-btn artifacts-search-clear"
                        aria-label="Clear artifact search" title="Clear search" hidden>&times;</button>
            </div>
            <select id="artifacts-sort">
                <option value="created_at:desc">Newest</option>
            </select>
            <button id="artifacts-new-btn"></button>
            <button id="artifacts-close-btn"></button>
            <div id="artifacts-list"></div>
        </div>
    `;
    window.AppState = {
        currentUser: { id: 'u1' },
        currentServer: { id: 's1' },
        currentChannel: { id: 'c1', server_id: 's1', channel_type: 'text' },
    };
    window.PlexiAPI = {
        request: async () => ({}),
        getArtifacts: (filters) => getArtifactsStub(filters),
    };
    ArtifactsPane.init();
    // Reset any search text a previous test left in module state, and let
    // the resulting debounced render flush before this test starts.
    const input = document.getElementById('artifacts-search');
    input.value = '';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await wait(220);
    getArtifactsStub = async () => ({ items: ALL_ITEMS.map((item) => ({ ...item })) });
    await ArtifactsPane.refresh();
}

const list = () => document.getElementById('artifacts-list');
const searchInput = () => document.getElementById('artifacts-search');
const outsideBtn = () => document.getElementById('outside-btn');
const card = (id) => list().querySelector(`.artifact-card[data-artifact-id="${id}"]`);
const cardCount = () => list().querySelectorAll('.artifact-card').length;

function type(value) {
    const input = searchInput();
    input.value = value;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

test('a debounced search landing restores focus to the fresh card for the focused artifact', async () => {
    await setup();
    assert.equal(cardCount(), 3, 'full list renders before filtering');
    type('Alpha');
    // Tab onto a card during the 150 ms debounce window.
    const oldCard = card('a3');
    assert.ok(oldCard, 'alpha sheet card renders before the landing');
    oldCard.focus();
    assert.equal(document.activeElement === oldCard, true, 'alpha sheet card focused during the window');
    await wait(220);
    const fresh = card('a3');
    assert.ok(fresh, 'fresh alpha sheet card renders after the landing');
    assert.equal(fresh === oldCard, false, 'landing rebuilt the card nodes');
    assert.equal(oldCard.isConnected, false, 'previous alpha sheet node was replaced by the landing');
    assert.equal(document.activeElement === fresh, true,
        'focus restored to the fresh card instead of <body>');
});

test('a debounced landing without the focused artifact parks focus on the search field', async () => {
    await setup();
    type('Beta');
    const oldCard = card('a3');
    assert.ok(oldCard, 'alpha sheet card renders before the landing');
    oldCard.focus();
    assert.equal(document.activeElement === oldCard, true, 'alpha sheet card focused during the window');
    await wait(220);
    assert.equal(card('a3'), null, 'focused artifact is filtered out by the landing');
    assert.equal(cardCount(), 1, 'only the matching card remains');
    assert.equal(document.activeElement === searchInput(), true,
        'focus parked on #artifacts-search, not the detached card or <body>');
});

test('a debounced landing never steals focus from a control outside the list', async () => {
    await setup();
    type('Alpha');
    const outside = outsideBtn();
    outside.focus();
    assert.equal(document.activeElement === outside, true, 'outside control focused during the window');
    await wait(220);
    assert.equal(cardCount(), 2, 'landing re-rendered the filtered list');
    assert.equal(document.activeElement === outside, true,
        'focus stayed outside the list and was not stolen into the search field');
});

test('typing in the search field keeps focus there across the debounced landing', async () => {
    await setup();
    const input = searchInput();
    input.focus();
    type('Alpha');
    assert.equal(document.activeElement === input, true, 'search field focused while typing');
    await wait(220);
    assert.equal(cardCount(), 2, 'landing narrowed the list');
    assert.equal(document.activeElement === input, true,
        'focus stayed in the search field; the landing did not move it');
});

test('an async load landing restores focus to the fresh card while focus stayed parked', async () => {
    await setup();
    const oldCard = card('a2');
    assert.ok(oldCard, 'beta card renders before the load');
    oldCard.focus();
    assert.equal(document.activeElement === oldCard, true, 'beta card focused before the load');
    let release;
    getArtifactsStub = () => new Promise((resolve) => {
        release = () => resolve({ items: ALL_ITEMS.map((item) => ({ ...item })) });
    });
    const landing = ArtifactsPane.refresh();
    const parkedDuringFlight = document.activeElement === searchInput();
    release();
    await landing;
    assert.equal(parkedDuringFlight, true,
        'focus parked on #artifacts-search during the load flight, not stranded on <body>');
    const fresh = card('a2');
    assert.ok(fresh, 'fresh beta card renders after the load');
    assert.equal(fresh === oldCard, false, 'load rebuilt the card nodes');
    assert.equal(document.activeElement === fresh, true,
        'focus restored to the fresh card instead of <body>');
});

test('an async load landing without the focused artifact parks focus on the search field', async () => {
    await setup();
    card('a2').focus();
    assert.equal(document.activeElement === card('a2'), true, 'beta card focused before the load');
    getArtifactsStub = async () => ({ items: [{ ...ALL_ITEMS[0] }] });
    await ArtifactsPane.refresh();
    assert.equal(card('a2'), null, 'focused artifact is missing from the loaded items');
    assert.equal(cardCount(), 1, 'only the loaded card renders');
    assert.equal(document.activeElement === searchInput(), true,
        'focus parked on #artifacts-search, not the detached card or <body>');
});

test('an async load error landing parks focus on the search field', async () => {
    await setup();
    card('a2').focus();
    assert.equal(document.activeElement === card('a2'), true, 'beta card focused before the load');
    getArtifactsStub = async () => ({ error: { message: 'offline' } });
    await ArtifactsPane.refresh();
    assert.equal(list().querySelector('.artifacts-load-error') !== null, true, 'error state renders');
    assert.equal(document.activeElement === searchInput(), true,
        'focus parked on #artifacts-search after the error landing');
});

test('an async load thrown-error landing parks focus on the search field', async () => {
    await setup();
    card('a2').focus();
    assert.equal(document.activeElement === card('a2'), true, 'beta card focused before the load');
    getArtifactsStub = async () => { throw new Error('network down'); };
    await ArtifactsPane.refresh();
    assert.equal(list().querySelector('.artifacts-load-error') !== null, true, 'error state renders');
    assert.equal(document.activeElement === searchInput(), true,
        'focus parked on #artifacts-search after the thrown-error landing');
});

test('an async load landing never steals focus moved outside during the flight', async () => {
    await setup();
    card('a2').focus();
    assert.equal(document.activeElement === card('a2'), true, 'beta card focused before the load');
    let release;
    getArtifactsStub = () => new Promise((resolve) => {
        release = () => resolve({ items: ALL_ITEMS.map((item) => ({ ...item })) });
    });
    const landing = ArtifactsPane.refresh();
    await wait(30);
    const outside = outsideBtn();
    outside.focus();
    assert.equal(document.activeElement === outside, true, 'outside control focused during the flight');
    release();
    await landing;
    assert.equal(document.activeElement === outside, true,
        'focus stayed where the user moved it; the landing did not steal it back');
});
