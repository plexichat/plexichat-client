// A11Y regression: the PlexiStash "Add people" share picker is a single-select
// listbox, but its role=option results never carried aria-selected. A chosen
// user only appeared as a chip outside the listbox, so a screen reader could
// not tell which option was selected. This asserts that each option reports an
// explicit aria-selected that follows the picker's selection state.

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
    if (String(url).includes('/search/users')) {
        return new Response(JSON.stringify({ items: PEOPLE }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
        });
    }
    return new Response(JSON.stringify({ error: { message: 'nope' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
    });
};

const { mountStashWorkspace } = await import(
    '../../src/js/suite/apps/plexistash/workspace.js'
);

function setup() {
    const host = document.createElement('div');
    document.body.appendChild(host);
    mountStashWorkspace(host, { id: '7', title: 'Report.txt', item_type: 'file' }, { onBack() {} });
    const shareBtn = Array.from(host.querySelectorAll('button'))
        .find((b) => b.textContent.trim() === 'Share');
    shareBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const dialog = document.querySelector('[role="dialog"]');
    const search = dialog.querySelector('.plexistash-share-searchrow input');
    return { host, dialog, search };
}

async function runSearch(searchInput) {
    searchInput.value = 'al';
    searchInput.dispatchEvent(new win.Event('input', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 450));
    return Array.from(document.querySelectorAll('.plexistash-share-results [role="option"]'));
}

test('share result options expose aria-selected that tracks the picker selection', async () => {
    const { dialog, search: searchInput } = setup();

    let options = await runSearch(searchInput);
    assert.equal(options.length, 2, 'the user search renders option rows');
    for (const option of options) {
        assert.ok(['true', 'false'].includes(option.getAttribute('aria-selected')),
            'each role=option reports an explicit aria-selected state');
    }
    assert.ok(options.every((option) => option.getAttribute('aria-selected') === 'false'),
        'no user is selected initially');

    // Pick Alice; the picker's selection state now points at user id 1.
    options.find((option) => option.textContent.includes('alice'))
        .dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    assert.ok(dialog.querySelector('.plexistash-share-selected .plexistash-share-chip'),
        'the chosen user is shown visually as a chip');

    // A fresh search rebuilds the listbox; aria-selected must follow the
    // selection state rather than staying stale/false on the chosen option.
    options = await runSearch(searchInput);
    assert.equal(options.length, 2);
    const alice = options.find((option) => option.textContent.includes('alice'));
    const bob = options.find((option) => option.textContent.includes('bob'));
    assert.equal(alice.getAttribute('aria-selected'), 'true', 'selected user reports true');
    assert.equal(bob.getAttribute('aria-selected'), 'false', 'unselected user reports false');

    // Clearing the chip clears the selection state and the announced state too.
    dialog.querySelector('[aria-label^="Remove "]')
        .dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    options = await runSearch(searchInput);
    assert.equal(options.length, 2, 'both share options re-render after clearing');
    assert.ok(options.every((option) => option.getAttribute('aria-selected') === 'false'),
        'clearing selection resets aria-selected on every option');
});
