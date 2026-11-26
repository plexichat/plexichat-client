/**
 * A11y regression: updateResults()/renderSearchResults() rewrite #search-results
 * (a plain div) with no live region and no toast, so screen-reader users are
 * never told how many messages a search returned. The count is now mirrored
 * into a persistent, visually-hidden polite live region. Assertions are scalar
 * / boolean only (no happy-dom DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const {
    announceSearchResults,
    clearSearchResultsStatus,
    syncSearchResultsOwner,
    SEARCH_LIVE_REGION_ID,
} = await import('../../src/js/modules/messages/search-live-status.js');

function setup() {
    document.body.innerHTML = '<div id="search-results"></div>';
}

function liveRegion() {
    return document.getElementById(SEARCH_LIVE_REGION_ID);
}

test('search result count is mirrored into a persistent polite live region', () => {
    setup();
    announceSearchResults(12);

    const region = liveRegion();
    assert.ok(region, 'live region exists');
    assert.equal(region.getAttribute('role'), 'status');
    assert.equal(region.getAttribute('aria-live'), 'polite');
    assert.equal(region.getAttribute('aria-atomic'), 'true');
    assert.equal(region.classList.contains('pcx-sr-only'), true, 'visually hidden, no restyle');
    assert.equal(region.textContent, '12 results');

    // The visible results container is still the element the renderer owns;
    // the mirror never hijacks or restyles it.
    assert.equal(document.getElementById('search-results').innerHTML, '');
});

test('singular, zero and dedupe of identical copy', () => {
    setup();
    announceSearchResults(1);
    assert.equal(liveRegion().textContent, '1 result');

    announceSearchResults(1);
    assert.equal(liveRegion().textContent, '1 result', 'repeat announcement does not change the region');

    announceSearchResults(0);
    assert.equal(liveRegion().textContent, 'No results', 'zero is announced');
    assert.equal(document.querySelectorAll(`#${SEARCH_LIVE_REGION_ID}`).length, 1,
        'a single persistent region is reused');
});

test('account switch clears the search live region (no cross-account leakage)', () => {
    setup();
    syncSearchResultsOwner('user-a');
    announceSearchResults(12);
    assert.equal(liveRegion().textContent, '12 results');

    syncSearchResultsOwner('user-b');
    assert.equal(liveRegion().textContent === '', true, 'previous account count cleared on switch');

    clearSearchResultsStatus();
    assert.equal(liveRegion().textContent === '', true, 'explicit clear empties the region');
});
