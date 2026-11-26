// Perf regression: renderSearchResults() rebuilt every row from scratch on
// every call, including cached/deduped responses and repeated debounced
// queries that return an identical result set. The rows are a pure function
// of the visible result fields, so an identical repaint must mount nothing.
// This test counts container rewrites (row mounts) as scalars only; it never
// deep-diffs happy-dom DOM objects (512 MB OOM in this repo).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;
globalThis.AppState = {
    currentUser: { id: 'u1' },
    currentChannel: { id: 'c1' },
    currentServer: null,
    messages: {},
    relationships: [],
    members: {},
};
window.AppState = globalThis.AppState;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;

await import('../../src/js/modules/messages/message-ui.js');
const { renderSearchResults } = window.MessageUI;

const results = () => [1, 2, 3].map((i) => ({
    id: `m-${i}`,
    channel_id: 'chan-1',
    server_id: 'srv-1',
    author_username: `Author ${i}`,
    content: `Body ${i}`,
    created_at: 1718452800000,
    score: 1,
}));

function harness() {
    document.body.innerHTML = '<div id="search-results"></div>';
    const container = document.getElementById('search-results');
    // happy-dom keeps the innerHTML accessor on Element.prototype; find it
    // by walking the chain rather than assuming a prototype depth.
    let proto = Object.getPrototypeOf(container);
    let desc = null;
    while (proto && !desc) {
        desc = Object.getOwnPropertyDescriptor(proto, 'innerHTML');
        proto = Object.getPrototypeOf(proto);
    }
    let writes = 0;
    Object.defineProperty(container, 'innerHTML', {
        configurable: true,
        get() { return desc.get.call(this); },
        set(value) { writes += 1; return desc.set.call(this, value); },
    });
    return { container, get writes() { return writes; } };
}

test('an identical result set does not rebuild the strip', () => {
    const h = harness();
    const data = results();
    renderSearchResults(data);
    assert.equal(h.writes, 1, 'first render mounts the strip once');
    const firstRow = h.container.querySelector('.search-result');
    assert.equal(h.container.querySelectorAll('.search-result').length, 3, 'one row per result');
    // A fresh array with the same visible fields is the unchanged model.
    renderSearchResults(data.map((r) => ({ ...r })));
    assert.equal(h.writes, 1, 'identical results must not rewrite the strip');
    assert.equal(h.container.querySelector('.search-result'), firstRow, 'rows are reused, not rebuilt');
    assert.equal(h.container.querySelectorAll('.search-result').length, 3, 'row count unchanged');
});

test('a real result change rebuilds the strip exactly once', () => {
    const h = harness();
    renderSearchResults(results());
    assert.equal(h.writes, 1, 'baseline mount');
    const changed = results();
    changed[1].content = 'a different body';
    renderSearchResults(changed);
    assert.equal(h.writes, 2, 'one rewrite after a visible field change');
    assert.equal(h.container.querySelectorAll('.search-result').length, 3, 'rows remain bounded');
});

test('an externally cleared strip forces a rebuild', () => {
    const h = harness();
    renderSearchResults(results());
    assert.equal(h.writes, 1, 'baseline mount');
    h.container.innerHTML = '';
    const afterClear = h.writes;
    assert.equal(afterClear, 2, 'the external clear is counted');
    renderSearchResults(results());
    assert.equal(h.writes, afterClear + 1, 'a cleared strip cannot reuse the memoized key');
    assert.equal(h.container.querySelectorAll('.search-result').length, 3, 'rows restored');
});

test('an empty result set still paints the empty state', () => {
    const h = harness();
    renderSearchResults(results());
    assert.equal(h.writes, 1, 'baseline mount');
    renderSearchResults([]);
    assert.equal(h.container.querySelectorAll('.search-result').length, 0, 'no rows for empty results');
    assert.equal(h.container.querySelectorAll('.empty-state').length, 1, 'empty state mounted');
});
