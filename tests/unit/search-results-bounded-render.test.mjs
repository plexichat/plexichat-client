// Security regression (unbounded result list): the message-search renderer
// used to build one DOM node and two click listeners for *every* row in the
// server response. A hostile/oversized search body (or any direct caller of
// the globally exposed renderer) could therefore pin an unbounded number of
// nodes on the main thread. The renderer must cap the rows it mounts while
// leaving every escaping/sanitization guard intact.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', {
    value: window.navigator,
    configurable: true,
});

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;

globalThis.AppState = {
    currentUser: { id: 'u1' },
    currentChannel: { id: 'chan-1' },
    currentServer: null,
    messages: {},
    relationships: [],
    members: {},
};
window.AppState = globalThis.AppState;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;

await import('../../src/js/modules/messages/message-ui.js');

const XSS_HTML = '<img src=x onerror="window.__searchPwned=1">';
const XSS_ATTR = 'a" onmouseover="window.__searchPwned=1';

function makeResults(count, hostile = false) {
    return Array.from({ length: count }, (_, i) => ({
        id: hostile && i === 0 ? XSS_ATTR : `msg-${i}`,
        channel_id: 'chan-1',
        author_username: hostile && i === 0 ? XSS_HTML : `Author ${i}`,
        content: hostile && i === 0 ? XSS_HTML : `Body ${i}`,
        highlight: hostile && i === 0 ? XSS_HTML : null,
        created_at: 1718452800000,
    }));
}

function render(results) {
    document.body.innerHTML = '<div id="search-results"></div>';
    const container = document.getElementById('search-results');
    window.MessageUI.renderSearchResults(results);
    return container;
}

test('renderer exposes a fixed, bounded result cap', () => {
    const cap = window.MessageUI.MAX_SEARCH_RESULTS;
    assert.equal(typeof cap === 'number' && Number.isInteger(cap) && cap > 0, true,
        'MAX_SEARCH_RESULTS must be a positive integer');
    assert.equal(cap <= 100, true, 'the cap must be a small, bounded value');
});

test('a huge server-controlled result list mounts only a bounded window', () => {
    const container = render(makeResults(1500));
    const rows = container.querySelectorAll('.search-result');
    const cap = window.MessageUI.MAX_SEARCH_RESULTS;
    assert.equal(rows.length > 0, true, 'some rows mount');
    assert.equal(rows.length <= cap, true,
        `mounted rows must be capped at ${cap}, got ${rows.length}`);
    assert.equal(rows[0].dataset.messageId, 'msg-0', 'the head of the list is kept in order');
});

test('the bound does not weaken escaping of hostile search-result fields', () => {
    const container = render(makeResults(600, true));
    assert.equal(window.__searchPwned, undefined, 'no injected handler may run');
    assert.equal(container.querySelectorAll('img').length, 0, 'no injected <img> element');
    assert.equal(container.querySelectorAll('[onerror]').length, 0, 'no onerror handler');
    assert.equal(container.querySelectorAll('[onmouseover]').length, 0, 'no attribute breakout');
    assert.equal(container.textContent.includes(XSS_HTML), true,
        'payload survives only as escaped text');
});

test('a small result list still renders every row', () => {
    const container = render(makeResults(3));
    assert.equal(container.querySelectorAll('.search-result').length, 3,
        'normal-sized results render in full');
});
