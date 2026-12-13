// Regression: the PlexiStash share panel's "Add people" user search is a
// combobox listbox whose options hold focus (roving tabindex, arrow-key
// navigation). A debounced search that was already in flight when the user
// Tabbed/arrowed onto an option lands by rebuilding the list
// (resultsEl.innerHTML = '' in runSearch, and in showUserSearchFailure for
// the error landing). That detaches the focused option and dumps keyboard
// focus on <body> -- the same strand the message-search suggestion-strip
// fix guarded, still open here for the success and error landings (only
// the pick path was guarded). The landing must restore focus to the fresh
// option for the same user, park focus on the combobox search field when
// that user (or the list) is gone, and never steal focus from a control
// outside the list. Scalar/boolean assertions only -- no happy-dom DOM
// deep-diff.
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

const PEOPLE = [
    { id: 1, username: 'alice', display_name: 'Alice' },
    { id: 2, username: 'bob', display_name: 'Bob' },
];

// The next /search/users fetch resolves with immediateBody; tests swap in
// a deferred responder so a landing can be delivered while an option from
// the previous rendering already holds focus.
let searchResponder = () => Promise.resolve(new Response(
    JSON.stringify({ items: PEOPLE }),
    { status: 200, headers: { 'content-type': 'application/json' } },
));

globalThis.fetch = (url) => {
    const target = String(url);
    if (target.includes('/search/users')) return searchResponder();
    const json = (body) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    if (target.includes('/suite/stash/items/') && target.includes('/versions')) {
        return json({ items: [] });
    }
    if (target.includes('/suite/stash/items/')) {
        const id = decodeURIComponent(target.split('/suite/stash/items/')[1].split(/[?/]/)[0]);
        return json({ id, title: 'Report.txt', item_type: 'file', grants: [] });
    }
    if (target.includes('/suite/stash/collections')) return json({ items: [] });
    return json({ error: { message: 'nope' } });
};

const { mountStashWorkspace } = await import(
    '../../src/js/suite/apps/plexistash/workspace.js'
);

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function waitFor(predicate, label) {
    for (let attempt = 0; attempt < 400; attempt += 1) {
        if (predicate()) return;
        await wait(10);
    }
    assert.fail(`timed out waiting for ${label}`);
}

// Defer the next user-search fetch; the returned array collects its settle
// function once the debounced runSearch issues the request.
function deferNextSearch(body) {
    const resolvers = [];
    searchResponder = () => new Promise((resolve) => {
        resolvers.push(() => resolve(new Response(
            JSON.stringify(body),
            { status: 200, headers: { 'content-type': 'application/json' } },
        )));
    });
    return resolvers;
}

let queryCounter = 0;
// Distinct query per landing so the search dedup cache never serves a
// previous phase's settled body instead of the deferred fetch.
function nextQuery() {
    queryCounter += 1;
    return `user${queryCounter}`;
}

async function openSharePanel(itemId) {
    const host = document.createElement('div');
    document.body.appendChild(host);
    mountStashWorkspace(host, { id: itemId, title: 'Report.txt', item_type: 'file' }, { onBack() {} });
    const shareBtn = Array.from(host.querySelectorAll('button'))
        .find((b) => b.textContent.trim() === 'Share');
    assert.ok(shareBtn, 'share button renders');
    shareBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const dialog = host.querySelector('[role="dialog"]');
    assert.ok(dialog, 'share dialog opens');
    const search = () => dialog.querySelector('.plexistash-share-searchrow input');
    const options = () => Array.from(dialog.querySelectorAll('.plexistash-share-results [role="option"]'));
    searchResponder = () => Promise.resolve(new Response(
        JSON.stringify({ items: PEOPLE }),
        { status: 200, headers: { 'content-type': 'application/json' } },
    ));
    search().value = nextQuery();
    search().dispatchEvent(new win.Event('input', { bubbles: true }));
    await waitFor(() => options().length === 2, 'initial user search results to render');
    return { host, dialog, search, options };
}

// Arm a deferred landing, retype in the search field (focus there), then
// move focus onto the bob option of the current rendering -- the
// stale-list race: the debounce/flight window outlives the Tab.
async function armLandingOnBob({ host, search, options }, body) {
    const resolvers = deferNextSearch(body);
    const field = search();
    field.value = nextQuery();
    field.dispatchEvent(new win.Event('input', { bubbles: true }));
    const bob = options().find((option) => option.textContent.includes('bob'));
    assert.ok(bob, 'bob option renders before the landing');
    bob.focus();
    assert.equal(document.activeElement === bob, true, 'bob option focused before the landing');
    await waitFor(() => resolvers.length >= 1, 'deferred search fetch to be issued');
    resolvers[resolvers.length - 1]();
    return bob;
}

test('a success landing without the focused user parks focus on the search field', async () => {
    const ctx = await openSharePanel('31');
    try {
        const oldBob = await armLandingOnBob(ctx, { items: [PEOPLE[0]] });
        await waitFor(() => ctx.options().length === 1, 'fresh single-option results to render');
        assert.equal(oldBob.isConnected, false, 'previous bob node was replaced by the landing');
        assert.equal(document.activeElement === ctx.search(), true,
            'focus parked on the combobox search field, not the detached option or <body>');
    } finally {
        ctx.host.remove();
    }
});

test('a success landing with the focused user restores focus to the fresh option', async () => {
    const ctx = await openSharePanel('32');
    try {
        const oldBob = await armLandingOnBob(ctx, { items: PEOPLE });
        await waitFor(
            () => ctx.options().some((option) => option.textContent.includes('bob') && option !== oldBob),
            'fresh results to render',
        );
        const freshBob = ctx.options().find((option) => option.textContent.includes('bob'));
        assert.ok(freshBob, 'fresh bob option renders');
        assert.equal(freshBob === oldBob, false, 'landing rebuilt the option nodes');
        assert.equal(document.activeElement === freshBob, true,
            'focus restored to the fresh bob option instead of <body>');
    } finally {
        ctx.host.remove();
    }
});

test('an error landing parks focus on the search field', async () => {
    const ctx = await openSharePanel('33');
    try {
        await armLandingOnBob(ctx, { error: { code: 0, message: 'offline' } });
        await waitFor(
            () => !!ctx.dialog.querySelector('.plexistash-share-result-retry'),
            'retry control to render',
        );
        assert.equal(document.activeElement === ctx.search(), true,
            'focus parked on the combobox search field after the error landing');
    } finally {
        ctx.host.remove();
    }
});

test('a landing never steals focus from a control outside the list', async () => {
    const ctx = await openSharePanel('34');
    try {
        const resolvers = deferNextSearch({ items: PEOPLE });
        const field = ctx.search();
        field.value = nextQuery();
        field.dispatchEvent(new win.Event('input', { bubbles: true }));
        const perms = ctx.dialog.querySelector('.plexistash-share-perms');
        assert.ok(perms, 'permission select renders');
        perms.focus();
        assert.equal(document.activeElement === perms, true, 'permission select focused before the landing');
        await waitFor(() => resolvers.length >= 1, 'deferred search fetch to be issued');
        const oldBob = ctx.options().find((option) => option.textContent.includes('bob'));
        resolvers[resolvers.length - 1]();
        await waitFor(
            () => ctx.options().some((option) => option.textContent.includes('bob') && option !== oldBob),
            'fresh results to render',
        );
        assert.equal(document.activeElement === perms, true,
            'focus stayed on the permission select and was not stolen into the search field');
    } finally {
        ctx.host.remove();
    }
});
