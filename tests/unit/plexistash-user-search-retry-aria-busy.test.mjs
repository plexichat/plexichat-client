// Regression: the PlexiStash share-target user search used to leave a failed
// query as a dead-end "Try again." message with no retry action, and never
// exposed its loading state to assistive technology. This asserts only scalar
// attributes and control presence (no deep DOM diffs).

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

const PEOPLE = [{ id: 1, username: 'alice', display_name: 'Alice' }];
let searchCalls = 0;
let failNext = true;
const resolvers = [];
globalThis.fetch = (url) => {
    if (String(url).includes('/search/users')) {
        searchCalls += 1;
        const shouldFail = failNext;
        failNext = true;
        return new Promise((resolve) => {
            resolvers.push(() => resolve(new Response(
                JSON.stringify(shouldFail
                    ? { error: { code: 0, message: 'offline' } }
                    : { items: PEOPLE }),
                { status: 200, headers: { 'content-type': 'application/json' } },
            )));
        });
    }
    return Promise.resolve(new Response(JSON.stringify({ error: { message: 'nope' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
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
        dialog,
        results: dialog.querySelector('.plexistash-share-results'),
        search: dialog.querySelector('.plexistash-share-searchrow input'),
    };
}

test('user search is aria-busy while loading and offers a working retry on failure', async () => {
    const { host, results, search } = setup();
    try {
        assert.equal(results.getAttribute('aria-busy'), null, 'not busy before a query');

        search.value = 'al';
        search.dispatchEvent(new win.Event('input', { bubbles: true }));
        await wait(340); // shared 300ms debounce gate
        assert.equal(results.getAttribute('aria-busy'), 'true', 'list is busy while the request is in flight');
        assert.equal(search.getAttribute('aria-busy'), 'true', 'combobox is busy while the request is in flight');

        resolvers.shift()();
        await wait(50);
        assert.equal(results.getAttribute('aria-busy'), 'false', 'busy cleared when the failure settles');
        const retry = results.querySelector('.plexistash-share-result-retry');
        assert.ok(retry, 'the failure renders a retry control');
        assert.equal(retry.tagName.toLowerCase(), 'button', 'retry is an actionable button');
        assert.equal(retry.getAttribute('aria-label'), 'Retry user search');
        assert.equal(searchCalls, 1, 'one request so far');

        failNext = false;
        retry.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
        await wait(20);
        assert.equal(results.getAttribute('aria-busy'), 'true', 'retry re-enters the loading state');
        assert.equal(searchCalls, 2, 'retry re-issued the user search');

        resolvers.shift()();
        await wait(50);
        assert.equal(results.getAttribute('aria-busy'), 'false', 'busy cleared on success');
        assert.equal(results.querySelector('.plexistash-share-result-retry'), null, 'retry gone after success');
        assert.equal(results.querySelectorAll('[role="option"]').length, 1, 'retry rendered the result');
    } finally {
        host.remove();
    }
});
