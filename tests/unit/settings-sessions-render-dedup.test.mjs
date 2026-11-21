/**
 * Perf regression: the settings session list used to be rebuilt with
 * `innerHTML = rows.map(...).join('')` on every load — initial load,
 * revoke-one, revoke-all and account re-entry — even when the visible rows
 * were unchanged. The pure derivation was already memoized, but the DOM parse
 * and the escaping/template assembly still ran every time.
 *
 * The fix keeps a JSON render key on the container element itself. Identical
 * loads are now a no-op; any real change (row edit, add/remove/reorder, branch
 * change, or a replacement element) rebuilds. This suite proves the dedup is
 * real (builder/DOM nodes untouched on a hit), that escaping still holds, and
 * that no markup can be reused across a different state or a different user.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
window.PlexiAPI = PlexiAPI;
globalThis.confirm = () => true;
window.confirm = globalThis.confirm;
globalThis.showToast = () => {};
window.showToast = globalThis.showToast;

const { loadSessions: loadCanonical } = await import(
    '../../src/js/settings/sessions/index.js'
);
const { loadSessions: loadLegacy } = await import(
    '../../src/js/modules/settings/settings-sessions.js'
);
const {
    renderSessionsList,
    sessionRowsRenderKey,
    SESSION_RENDER_KEY_ATTR,
} = await import('../../src/js/settings/sessions/render-dedup.js');

function sessions(n = 3) {
    return Array.from({ length: n }, (_, i) => ({
        id: `s-${i}`,
        current: i === 0,
        user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0 Safari/537.36',
        device: null,
        ip_address: `203.0.113.${i + 1}`,
        ip: null,
        last_activity: 1700000000 + i,
        last_used: null,
    }));
}

function mount() {
    document.body.innerHTML = '<div id="sessions-list"></div>';
    return document.getElementById('sessions-list');
}

test('helper skips both the DOM parse and the escaping/template builder on a hit', () => {
    const el = document.createElement('div');
    const key = sessionRowsRenderKey([{ id: 'a', ipText: '1.2.3.4' }]);
    let builds = 0;

    assert.equal(renderSessionsList(el, key, () => { builds += 1; return '<b>one</b>'; }), true);
    assert.equal(builds, 1, 'first render builds');
    const child = el.firstElementChild;
    assert.equal(el.dataset[SESSION_RENDER_KEY_ATTR], key, 'key stored on the element');

    assert.equal(renderSessionsList(el, key, () => { builds += 1; return '<b>two</b>'; }), false);
    assert.equal(builds, 1, 'builder never ran for an identical key');
    assert.equal(el.firstElementChild, child, 'existing DOM node was not replaced');
    assert.equal(el.textContent, 'one', 'no markup from the skipped render leaked in');

    assert.equal(renderSessionsList(el, 'empty', () => { builds += 1; return '<i>empty</i>'; }), true);
    assert.equal(builds, 2, 'a different state does rebuild');
    assert.equal(el.firstElementChild.tagName, 'I');
});

test('JSON row key keeps distinct shapes and payloads distinct', () => {
    const a = sessionRowsRenderKey([{ x: 'ab' }]);
    const b = sessionRowsRenderKey([{ x: 'a' }, { x: 'b' }]);
    assert.notEqual(a, b, 'a delimiter-looking value cannot collide with two rows');
    assert.notEqual(
        sessionRowsRenderKey(sessions(2)),
        sessionRowsRenderKey(sessions(3)),
        'row count is part of the key',
    );
});

test('canonical settings page reuses the DOM across repeated identical loads', async () => {
    const list = sessions(40);
    PlexiAPI.getSessions = async () => list;
    const container = mount();

    let rebuilds = 0;
    let previous = null;
    for (let i = 0; i < 20; i += 1) {
        await loadCanonical();
        const current = container.firstElementChild;
        if (current !== previous) rebuilds += 1;
        previous = current;
    }

    assert.equal(rebuilds, 1, '20 identical loads produced exactly one DOM rebuild');
    assert.equal(container.querySelectorAll('.session-item').length, 40);
    assert.equal(container.firstElementChild, previous);
    assert.equal(container.dataset[SESSION_RENDER_KEY_ATTR], sessionRowsRenderKey(
        // The rows include formatted dates, so read the key back from the live
        // render rather than recomputing the derivation here.
        JSON.parse(container.dataset[SESSION_RENDER_KEY_ATTR].slice('rows:'.length)),
    ), 'the stored key is a JSON array of the rendered rows');
});

test('a row edit, add, remove and reorder each force a fresh canonical render', async () => {
    let list = sessions(3);
    PlexiAPI.getSessions = async () => list;
    const container = mount();
    await loadCanonical();
    const firstChild = container.firstElementChild;

    await loadCanonical();
    assert.equal(container.firstElementChild, firstChild, 'unchanged list is a no-op');

    list = sessions(3);
    list[1].ip_address = '198.51.100.9';
    PlexiAPI.getSessions = async () => list;
    await loadCanonical();
    assert.notEqual(container.firstElementChild, firstChild, 'an edited row rebuilds');
    assert.match(container.textContent, /198\.51\.100\.9/, 'the new IP is rendered');
    const editedChild = container.firstElementChild;

    list = sessions(4);
    PlexiAPI.getSessions = async () => list;
    await loadCanonical();
    assert.notEqual(container.firstElementChild, editedChild, 'an added row rebuilds');
    assert.equal(container.querySelectorAll('.session-item').length, 4);

    list = sessions(2);
    PlexiAPI.getSessions = async () => list;
    await loadCanonical();
    assert.equal(container.querySelectorAll('.session-item').length, 2, 'a removed row rebuilds');

    list = sessions(2).reverse();
    PlexiAPI.getSessions = async () => list;
    await loadCanonical();
    assert.equal(container.querySelector('.session-item').dataset.sessionId, 's-1',
        'a reordered list renders in the new order');
});

test('branch changes and a replaced element cannot reuse another state or user', async () => {
    const list = sessions(2);
    PlexiAPI.getSessions = async () => list;
    let container = mount();
    await loadCanonical();
    const rowChild = container.firstElementChild;

    PlexiAPI.getSessions = async () => [];
    await loadCanonical();
    assert.match(container.textContent, /No active sessions found/);
    assert.notEqual(container.firstElementChild, rowChild, 'empty branch rebuilt');
    assert.equal(container.dataset[SESSION_RENDER_KEY_ATTR], 'empty');

    PlexiAPI.getSessions = async () => list;
    await loadCanonical();
    assert.notEqual(container.firstElementChild, rowChild, 'returning to rows rebuilt');
    assert.equal(container.querySelectorAll('.session-item').length, 2);

    PlexiAPI.getSessions = async () => ({ error: { message: 'denied' } });
    await loadCanonical();
    assert.match(container.textContent, /Unable to load sessions/);
    assert.equal(container.dataset[SESSION_RENDER_KEY_ATTR], 'error',
        'error branch has its own key');

    // A different account/page swaps in a fresh element. The key is
    // element-local, so a module-level key can never serve stale markup here.
    PlexiAPI.getSessions = async () => list;
    container = mount();
    await loadCanonical();
    assert.equal(container.querySelectorAll('.session-item').length, 2);
    assert.equal(container.dataset[SESSION_RENDER_KEY_ATTR], sessionRowsRenderKey(
        JSON.parse(container.dataset[SESSION_RENDER_KEY_ATTR].slice('rows:'.length)),
    ), 'the fresh element carries its own key');
});

test('escaping is unchanged on both first render and dedup repeat', async () => {
    const list = [{
        id: 'evil" data-x="1',
        current: false,
        user_agent: '<img src=x onerror="globalThis.__pwned=1">',
        ip_address: '"><script>globalThis.__pwned=2</script>',
        last_activity: 1700000000,
    }];
    PlexiAPI.getSessions = async () => list;
    const container = mount();

    await loadCanonical();
    const child = container.firstElementChild;
    assert.equal(container.querySelectorAll('img').length, 0, 'user-agent stayed text');
    assert.equal(container.querySelectorAll('script').length, 0, 'IP stayed text');
    assert.equal(container.querySelectorAll('[data-x]').length, 0, 'id did not break out');
    assert.equal(globalThis.__pwned, undefined, 'no payload executed');

    await loadCanonical();
    assert.equal(container.firstElementChild, child, 'repeat render skipped');
    assert.equal(container.querySelectorAll('img, script, [data-x]').length, 0,
        'a skipped render still leaves the escaped DOM in place');
    assert.match(container.textContent, /<img src=x onerror=/, 'literal payload visible as text');
});

test('legacy settings-sessions surface dedups its DOM rebuild too', async () => {
    let list = sessions(5);
    PlexiAPI.getSessions = async () => list;
    const container = mount();

    let rebuilds = 0;
    let previous = null;
    for (let i = 0; i < 12; i += 1) {
        await loadLegacy();
        const current = container.firstElementChild;
        if (current !== previous) rebuilds += 1;
        previous = current;
    }
    assert.equal(rebuilds, 1, '12 identical legacy loads produced one rebuild');
    assert.equal(container.querySelectorAll('.session-item').length, 5);

    list = sessions(6);
    PlexiAPI.getSessions = async () => list;
    await loadLegacy();
    assert.notEqual(container.firstElementChild, previous, 'a changed list still rebuilds');
    assert.equal(container.querySelectorAll('.session-item').length, 6);
});
