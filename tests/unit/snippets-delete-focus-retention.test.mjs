// Regression: deleting a snippet disables the clicked Delete button and
// then rebuilds #snippets-list via refreshList()/renderList()
// (replaceChildren), detaching it. The delete handler recorded neither
// focus nor row slot, so a keyboard user activating Delete was dumped on
// <body> inside the modal even when further snippet rows remained. Focus
// must move to the Delete button of the row that slides into the removed
// slot (scanning forward, then backward), falling back to the list
// container only when no row remains, and must not be stolen when the
// button never held focus -- mirroring refocusPasskeyRevoke for passkeys.
// Scalar/boolean assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.Event = window.Event;
window.showToast = () => {};

const MODULE_URL = '../../src/js/features/snippets.js';
let instance = 0;

async function freshModule() {
    instance += 1;
    return import(`${MODULE_URL}?test=${instance}`);
}

const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });
async function flush() {
    await settle();
    await settle();
    await settle();
}

function snippet(id, name) {
    return { id: String(id), name, content: `content ${name}`, created_at: 1, updated_at: 1 };
}

/**
 * Open the manager backed by a mutable server-side list, so the
 * post-delete refresh returns the survivors just like the real API.
 */
async function setup(mod, items) {
    document.body.innerHTML = '';
    let server = items.map((item) => ({ ...item }));
    globalThis.PlexiAPI = {
        listSnippets: async () => ({ snippets: server.map((item) => ({ ...item })) }),
        createSnippet: async () => ({ success: true }),
        updateSnippet: async () => ({ success: true }),
        deleteSnippet: async (id) => {
            server = server.filter((item) => String(item.id) !== String(id));
            return { success: true };
        },
    };
    window.PlexiAPI = globalThis.PlexiAPI;
    await mod.showSnippetsModal();
    const modal = document.getElementById('snippets-modal');
    return {
        modal,
        list: modal.querySelector('#snippets-list'),
        deleteButtons: modal.querySelectorAll('#snippets-list .feature-list-item [data-action="delete"]'),
    };
}

test('deleting the focused snippet moves focus to the next row delete button', async () => {
    document.body.innerHTML = '';
    const mod = await freshModule();
    const { modal, deleteButtons } = await setup(mod, [
        snippet(1, 'alpha'),
        snippet(2, 'beta'),
    ]);
    assert.equal(deleteButtons.length, 2, 'two delete buttons render');

    deleteButtons[0].focus();
    assert.equal(document.activeElement === deleteButtons[0], true,
        'first delete button focused before deletion');

    deleteButtons[0].click();
    await flush();

    const remaining = modal.querySelectorAll('#snippets-list .feature-list-item [data-action="delete"]');
    assert.equal(remaining.length, 1, 'one snippet remains after deletion');
    assert.equal(
        remaining[0].closest('[data-snippet-id]').dataset.snippetId,
        '2',
        'the remaining row is the second snippet',
    );
    assert.equal(document.activeElement === remaining[0], true,
        'focus moved to the remaining delete button instead of <body>');
});

test('deleting the last focused snippet moves focus back to the previous row', async () => {
    document.body.innerHTML = '';
    const mod = await freshModule();
    const { modal, deleteButtons } = await setup(mod, [
        snippet(1, 'alpha'),
        snippet(2, 'beta'),
    ]);
    assert.equal(deleteButtons.length, 2, 'two delete buttons render');

    deleteButtons[1].focus();
    assert.equal(document.activeElement === deleteButtons[1], true,
        'second delete button focused before deletion');

    deleteButtons[1].click();
    await flush();

    const remaining = modal.querySelectorAll('#snippets-list .feature-list-item [data-action="delete"]');
    assert.equal(remaining.length, 1, 'one snippet remains after deletion');
    assert.equal(
        remaining[0].closest('[data-snippet-id]').dataset.snippetId,
        '1',
        'the remaining row is the first snippet',
    );
    assert.equal(document.activeElement === remaining[0], true,
        'focus moved back to the remaining delete button instead of <body>');
});

test('deleting the only focused snippet falls back to the list container', async () => {
    document.body.innerHTML = '';
    const mod = await freshModule();
    const { modal, list, deleteButtons } = await setup(mod, [snippet(1, 'alpha')]);
    assert.equal(deleteButtons.length, 1, 'one delete button renders');

    deleteButtons[0].focus();
    assert.equal(document.activeElement === deleteButtons[0], true,
        'only delete button focused before deletion');

    deleteButtons[0].click();
    await flush();

    assert.equal(modal.querySelectorAll('#snippets-list .feature-list-item').length, 0,
        'no snippet rows remain');
    assert.equal(document.activeElement === list, true,
        'focus fell back to the list container instead of <body>');
    assert.equal(list.getAttribute('tabindex'), '-1', 'list is a focus stop');
});

test('deleting an unfocused snippet does not steal focus', async () => {
    document.body.innerHTML = '';
    const mod = await freshModule();
    const { modal, deleteButtons } = await setup(mod, [
        snippet(1, 'alpha'),
        snippet(2, 'beta'),
    ]);
    const nameInput = modal.querySelector('#snippet-name-input');
    nameInput.focus();
    assert.equal(document.activeElement === nameInput, true,
        'name input focused before deletion');

    deleteButtons[0].click();
    await flush();

    assert.equal(modal.querySelectorAll('#snippets-list .feature-list-item [data-action="delete"]').length, 1,
        'one snippet remains after deletion');
    assert.equal(document.activeElement === nameInput, true,
        'focus stayed on the unrelated control; deletion did not steal it');
});
