// Regression: the artifacts pane free-text search (#artifacts-search) had no
// clear affordance and no Escape-to-clear. Once a query narrowed the list the
// user had to select-all + Delete by hand; Escape did nothing. Clearing must
// reset BOTH the input and the module's filter state and re-render the FULL
// list, while leaving scope/account state untouched.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { ArtifactsPane } = await import('../../src/js/artifacts.js');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ALL_ITEMS = [
    { id: 'a1', artifact_type: 'upload', title: 'Alpha report', summary: 'first' },
    { id: 'a2', artifact_type: 'upload', title: 'Beta report', summary: 'second' },
    { id: 'a3', artifact_type: 'sum', title: 'Alpha sheet', summary: 'third' },
];

function setup() {
    document.body.innerHTML = `
        <button id="artifacts-toggle-btn"></button>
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
        getArtifacts: async () => ({ items: ALL_ITEMS.map((item) => ({ ...item })) }),
    };
    ArtifactsPane.init();
}

function list() {
    return document.getElementById('artifacts-list');
}

function cardCount() {
    return list().querySelectorAll('.artifact-card').length;
}

function type(value) {
    const input = document.getElementById('artifacts-search');
    input.value = value;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function key(name) {
    document.getElementById('artifacts-search').dispatchEvent(
        new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
    );
}

test('typing narrows the artifacts list to matching cards', async () => {
    setup();
    await ArtifactsPane.refresh();
    assert.equal(cardCount(), 3, 'full list renders before filtering');
    type('Beta');
    await wait(220);
    assert.equal(cardCount(), 1, 'only the matching card remains');
});

test('Escape clears the search input and restores the full list', async () => {
    setup();
    await ArtifactsPane.refresh();
    type('Beta');
    await wait(220);
    assert.equal(cardCount(), 1, 'precondition: list is filtered');

    key('Escape');

    const input = document.getElementById('artifacts-search');
    assert.equal(input.value === '', true, 'Escape blanks the search input');
    assert.equal(cardCount(), 3, 'Escape restores every artifact, not stale filtered rows');
});

test('a labelled clear control resets the query and re-renders the full list', async () => {
    setup();
    await ArtifactsPane.refresh();
    const row = document.querySelector('.artifacts-search-row');
    const clear = row.querySelector('#artifacts-search-clear, .artifacts-search-clear');
    assert.equal(Boolean(clear), true, 'a clear control exists in the search row');
    assert.equal((clear.getAttribute('aria-label') || '').toLowerCase().includes('clear'), true,
        'clear control carries a localizable aria-label');

    type('Alpha');
    await wait(220);
    assert.equal(cardCount(), 2, 'precondition: query narrows the list');
    clear.dispatchEvent(new window.Event('click', { bubbles: true }));

    const input = document.getElementById('artifacts-search');
    assert.equal(input.value === '', true, 'clear control blanks the search input');
    assert.equal(cardCount(), 3, 'clear control restores every artifact');
});

test('clearing the search leaves the active scope/account untouched', async () => {
    setup();
    await ArtifactsPane.refresh();
    type('Alpha');
    await wait(220);
    key('Escape');

    const scope = ArtifactsPane.getScope();
    assert.equal(scope.channel_id === 'c1', true, 'scope channel is unchanged by clearing');
    assert.equal(scope.server_id === 's1', true, 'scope server is unchanged by clearing');
});
