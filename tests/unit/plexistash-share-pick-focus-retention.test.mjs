// Regression: picking a user from the PlexiStash share panel's
// "Add people" results with the keyboard (arrow to a role=option row,
// then Enter/Space) calls setSelected(), which clears the results list
// via resultsEl.innerHTML = ''. That detaches the focused option and
// dumps keyboard focus on <body> inside the modal dialog, even though
// the combobox search field that owns the listbox is right there.
// Focus must return to the search field when the picked option held
// focus, and must not be stolen when the pick never held focus --
// mirroring the share-revoke refocus in workspace.js.
// Scalar/boolean assertions only -- no happy-dom DOM deep-diff.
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

globalThis.fetch = async (url) => {
    const target = String(url);
    const json = (body) => new Response(JSON.stringify(body), { status: 200 });
    if (target.includes('/search/users')) return json({ items: PEOPLE });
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
    for (let attempt = 0; attempt < 200; attempt += 1) {
        if (predicate()) return;
        await wait(10);
    }
    assert.fail(`timed out waiting for ${label}`);
}

async function openSharePanel(itemId, query) {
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
    await waitFor(() => search(), 'search field to render');
    const searchEl = search();
    searchEl.value = query;
    searchEl.dispatchEvent(new win.Event('input', { bubbles: true }));
    const options = () => Array.from(dialog.querySelectorAll('.plexistash-share-results [role="option"]'));
    await waitFor(() => options().length === 2, 'user search results to render');
    return {
        host,
        dialog,
        search,
        options,
        perms: () => dialog.querySelector('.plexistash-share-perms'),
    };
}

test('keyboard-picking the focused result returns focus to the search field', async () => {
    const { host, dialog, search, options } = await openSharePanel('21', 'al');
    try {
        const alice = options().find((option) => option.textContent.includes('alice'));
        assert.ok(alice, 'alice option renders');
        alice.focus();
        assert.equal(document.activeElement === alice, true, 'alice option focused before pick');

        alice.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

        assert.ok(dialog.querySelector('.plexistash-share-selected .plexistash-share-chip'),
            'the chosen user is shown as a chip');
        assert.equal(document.activeElement === search(), true,
            'focus returned to the search field instead of <body>');
        assert.equal(dialog.contains(document.activeElement), true, 'focus stayed inside the share dialog');
    } finally {
        host.remove();
    }
});

test('picking a result that never held focus does not steal focus', async () => {
    const { host, options, perms } = await openSharePanel('22', 'bo');
    try {
        const permsEl = perms();
        assert.ok(permsEl, 'permission select renders');
        permsEl.focus();
        assert.equal(document.activeElement === permsEl, true, 'permission select focused before pick');

        const bob = options().find((option) => option.textContent.includes('bob'));
        assert.ok(bob, 'bob option renders');
        bob.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));

        assert.equal(document.activeElement === permsEl, true,
            'focus was not stolen from the permission select');
    } finally {
        host.remove();
    }
});
