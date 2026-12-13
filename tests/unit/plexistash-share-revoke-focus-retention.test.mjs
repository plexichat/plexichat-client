// Regression: revoking a share grant from the PlexiStash share panel
// awaits revokeStashGrant(), then re-renders the whole panel body via
// renderShareBody() (body.innerHTML = ''), detaching the clicked Revoke
// button. The handler recorded neither focus nor row slot, so a keyboard
// user activating Revoke was dumped on <body> inside the modal dialog
// even when further grant rows remained. Focus must move to the Revoke
// button of the row that slides into the removed slot (forward, then
// backward), falling back to the add-people search field when no grant
// remains, and must not be stolen when Revoke never held focus --
// mirroring the snippet-delete refocus in features/snippets.js.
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

let serverGrants = [];

function grant(id, username) {
    return { id: String(id), subject_id: String(id), username, permissions: ['preview'] };
}

globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    const method = String(options?.method || 'GET').toUpperCase();
    const json = (body) => new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
    });
    if (target.includes('/suite/stash/grants/')) {
        const id = decodeURIComponent(target.split('/suite/stash/grants/')[1].split(/[?/]/)[0]);
        serverGrants = serverGrants.filter((item) => String(item.id) !== id);
        return json({ success: true });
    }
    if (target.includes('/suite/stash/items/') && target.includes('/versions')) {
        return json({ items: [] });
    }
    if (target.includes('/suite/stash/items/')) {
        const id = decodeURIComponent(target.split('/suite/stash/items/')[1].split(/[?/]/)[0]);
        return json({
            id,
            title: 'Report.txt',
            item_type: 'file',
            grants: serverGrants.map((item) => ({ ...item })),
        });
    }
    if (target.includes('/suite/stash/collections')) return json({ items: [] });
    if (method === 'GET') return json({ error: { message: 'nope' } });
    return json({ success: true });
};

const { mountStashWorkspace } = await import(
    '../../src/js/suite/apps/plexistash/workspace.js'
);

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function waitFor(predicate, label) {
    for (let attempt = 0; attempt < 100; attempt += 1) {
        if (predicate()) return;
        await wait(10);
    }
    assert.fail(`timed out waiting for ${label}`);
}

async function openSharePanel(itemId, grants) {
    serverGrants = grants.map((item) => ({ ...item }));
    const host = document.createElement('div');
    document.body.appendChild(host);
    mountStashWorkspace(host, { id: itemId, title: 'Report.txt', item_type: 'file' }, { onBack() {} });
    const shareBtn = Array.from(host.querySelectorAll('button'))
        .find((b) => b.textContent.trim() === 'Share');
    assert.ok(shareBtn, 'share button renders');
    shareBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const dialog = host.querySelector('[role="dialog"]');
    assert.ok(dialog, 'share dialog opens');
    await waitFor(
        () => dialog.querySelectorAll('.plexistash-share-list .plexistash-share [type="button"]').length === grants.length
            || (grants.length === 0 && dialog.textContent.includes('Not shared')),
        'grant rows to render',
    );
    return {
        host,
        dialog,
        revokes: () => Array.from(dialog.querySelectorAll('.plexistash-share-list .plexistash-share button')),
        search: () => dialog.querySelector('.plexistash-share-searchrow input'),
    };
}

function click(el) {
    el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
}

test('revoking the focused grant moves focus to the next row revoke button', async () => {
    const { host, dialog, revokes } = await openSharePanel('7', [grant(1, 'alice'), grant(2, 'bob')]);
    try {
        assert.equal(revokes().length, 2, 'two revoke buttons render');
        revokes()[0].focus();
        assert.equal(document.activeElement === revokes()[0], true, 'first revoke focused before revoke');

        click(revokes()[0]);
        await waitFor(() => revokes().length === 1, 'one grant to remain');

        assert.equal(serverGrants.length, 1, 'one grant remains on the server');
        assert.equal(document.activeElement === revokes()[0], true,
            'focus moved to the remaining revoke button instead of <body>');
        assert.equal(dialog.contains(document.activeElement), true, 'focus stayed inside the share dialog');
    } finally {
        host.remove();
    }
});

test('revoking the last focused grant moves focus back to the previous row', async () => {
    const { host, revokes } = await openSharePanel('8', [grant(1, 'alice'), grant(2, 'bob')]);
    try {
        assert.equal(revokes().length, 2, 'two revoke buttons render');
        revokes()[1].focus();
        assert.equal(document.activeElement === revokes()[1], true, 'second revoke focused before revoke');

        click(revokes()[1]);
        await waitFor(() => revokes().length === 1, 'one grant to remain');

        assert.equal(document.activeElement === revokes()[0], true,
            'focus moved back to the remaining revoke button instead of <body>');
    } finally {
        host.remove();
    }
});

test('revoking the only focused grant falls back to the search field', async () => {
    const { host, dialog, revokes, search } = await openSharePanel('9', [grant(1, 'alice')]);
    try {
        assert.equal(revokes().length, 1, 'one revoke button renders');
        revokes()[0].focus();
        assert.equal(document.activeElement === revokes()[0], true, 'only revoke focused before revoke');

        click(revokes()[0]);
        await waitFor(() => dialog.textContent.includes('Not shared'), 'empty grants note to render');

        assert.equal(revokes().length, 0, 'no grant rows remain');
        assert.equal(document.activeElement === search(), true,
            'focus fell back to the add-people search field instead of <body>');
    } finally {
        host.remove();
    }
});

test('revoking an unfocused grant does not steal focus', async () => {
    const { host, revokes, search } = await openSharePanel('10', [grant(1, 'alice'), grant(2, 'bob')]);
    try {
        const searchEl = search();
        assert.equal(revokes().length, 2, 'two revoke buttons render');
        searchEl.focus();
        assert.equal(document.activeElement === searchEl, true, 'search field focused before revoke');

        click(revokes()[0]);
        await waitFor(() => revokes().length === 1, 'one grant to remain');

        // The search field itself is rebuilt with the panel body, so focus
        // cannot stay on that detached node; the meaningful contract here
        // is that focus lands on the *new* search field (the rebuilt
        // successor of the control the user was on), never on a revoke
        // button the user was not operating.
        assert.equal(document.activeElement === search(), true,
            'focus followed the rebuilt search field instead of a revoke button');
        assert.notEqual(document.activeElement?.textContent?.trim(), 'Revoke',
            'revoke did not steal focus to a revoke button');
    } finally {
        host.remove();
    }
});
