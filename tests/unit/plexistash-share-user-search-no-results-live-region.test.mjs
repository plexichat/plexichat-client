// Regression: the PlexiStash share-target global user-search result list
// painted "No matching users found." only visually. Typing a query repainted
// that row in place with no role=status / aria-live, so screen-reader users
// never heard the outcome of a global search. This asserts the painted row
// carries live-region semantics. Scalar/attribute assertions only; no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://app.example/app.html' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
win.renderSpinner = () => document.createElement('span');
win.showToast = () => {};
win.confirm = () => false;

const resolvers = [];
globalThis.fetch = (url) => {
    if (String(url).includes('/search/users')) {
        return new Promise((resolve) => {
            resolvers.push(() => resolve(new Response(
                JSON.stringify({ items: [] }),
                { status: 200, headers: { 'content-type': 'application/json' } },
            )));
        });
    }
    return Promise.resolve(new Response(JSON.stringify({ error: { message: 'nope' } }), {
        status: 200, headers: { 'content-type': 'application/json' },
    }));
};

const { mountStashWorkspace } = await import(
    '../../src/js/suite/apps/plexistash/workspace.js'
);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function setup() {
    const host = document.createElement('div');
    document.body.appendChild(host);
    mountStashWorkspace(host, { id: '7', title: 'Report.txt', item_type: 'file' }, { onBack() {} });
    const shareBtn = Array.from(host.querySelectorAll('button'))
        .find((b) => b.textContent.trim() === 'Share');
    shareBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const dialog = host.querySelector('[role="dialog"]');
    return {
        host,
        results: dialog.querySelector('#plexistash-share-results'),
        search: dialog.querySelector('.plexistash-share-searchrow input'),
    };
}

test('global user-search no-results row is a polite atomic status live region', async () => {
    const { host, results, search } = setup();
    try {
        search.value = 'zzz';
        search.dispatchEvent(new win.Event('input', { bubbles: true }));
        await wait(340); // shared 300ms debounce gate
        resolvers.shift()(); // settle the global user-search request with zero items
        await wait(50);

        const empty = results.querySelector('.plexistash-share-result-empty');
        assert.ok(empty, 'the no-results row is painted');
        assert.equal(
            empty.textContent.includes('No matching users found.'), true,
            'visible copy is unchanged for sighted users',
        );
        assert.equal(empty.getAttribute('role'), 'status', 'row is a status');
        assert.equal(empty.getAttribute('aria-live'), 'polite', 'row announces politely');
        assert.equal(empty.getAttribute('aria-atomic'), 'true', 'whole message read atomically');
        assert.equal(results.classList.contains('hidden'), false, 'result list is visible');
        assert.equal(results.querySelectorAll('[role="option"]').length, 0, 'no result options painted');
    } finally {
        host.remove();
    }
});
