// Saved snippets ("quick replies") manager.
//
// Covers the contracts the UI owns: the name seeded from a message's opening
// words, caret insertion into the composer, owner-scoped list rendering with
// an honest empty state, insert/edit/delete round-trips through PlexiAPI, and
// escaped API text. Scalar assertions only -- no DOM deep-diffs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.Event = window.Event;
const toasts = [];
window.showToast = (message, type) => { toasts.push({ message, type }); };

const MODULE_URL = '../../src/js/features/snippets.js';
let instance = 0;

/** Import a fresh module instance so per-module state never leaks between tests. */
async function freshModule() {
    instance += 1;
    return import(`${MODULE_URL}?test=${instance}`);
}

function resetDom() {
    document.body.innerHTML = '';
}

function mountComposer(value = '') {
    document.body.innerHTML = '<textarea id="message-input"></textarea>';
    const input = document.getElementById('message-input');
    input.value = value;
    return input;
}

function snippet(id, name, content) {
    return { id: String(id), name, content, created_at: 1, updated_at: 1 };
}

function stubApi(overrides = {}) {
    const calls = { list: 0, create: [], update: [], delete: [] };
    globalThis.PlexiAPI = {
        listSnippets: async () => {
            calls.list += 1;
            return { snippets: [] };
        },
        createSnippet: async (name, content) => {
            calls.create.push({ name, content });
            return { success: true };
        },
        updateSnippet: async (id, data) => {
            calls.update.push({ id, data });
            return { success: true };
        },
        deleteSnippet: async (id) => {
            calls.delete.push(id);
            return { success: true };
        },
        ...overrides,
    };
    return calls;
}

async function openManager(mod, snippets = []) {
    stubApi({ listSnippets: async () => ({ snippets }) });
    await mod.showSnippetsModal();
    return document.getElementById('snippets-modal');
}

test('snippetNameFromContent uses the first words of the message', async () => {
    resetDom();
    const mod = await freshModule();
    assert.equal(mod.snippetNameFromContent('Hello team\nsecond line'), 'Hello team');
    assert.equal(mod.snippetNameFromContent('  \n  spaced   out  '), 'spaced out');
    assert.equal(mod.snippetNameFromContent(''), 'New snippet');
    const long = mod.snippetNameFromContent('x'.repeat(100));
    assert.equal(long.length, 40);
    assert.ok(long.endsWith('…'));
});

test('insertSnippetIntoComposer inserts at the caret and emits input', async () => {
    resetDom();
    const mod = await freshModule();
    const input = mountComposer('hello world');
    input.selectionStart = 5;
    input.selectionEnd = 5;
    let inputEvents = 0;
    input.addEventListener('input', () => { inputEvents += 1; });

    assert.equal(mod.insertSnippetIntoComposer(' there'), true);
    assert.equal(input.value, 'hello there world');
    assert.equal(inputEvents, 1);

    document.body.innerHTML = '';
    assert.equal(mod.insertSnippetIntoComposer('orphan'), false);
});

test('manager renders the list and the empty state', async () => {
    resetDom();
    const mod = await freshModule();
    const modal = await openManager(mod, [
        snippet(2, 'zeta', 'last by name'),
        snippet(1, 'alpha', 'first by name'),
    ]);
    const rows = modal.querySelectorAll('#snippets-list .feature-list-item');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].dataset.snippetId, '2');
    assert.equal(rows[0].querySelector('.feature-item-title').textContent, 'zeta');
    assert.equal(rows[0].querySelector('.feature-item-preview').textContent, 'last by name');

    await openManager(mod, []);
    const empty = document.querySelector('#snippets-list .feature-empty');
    assert.ok(empty);
    assert.match(empty.textContent, /No snippets yet/);
});

test('Insert puts the snippet in the composer and closes the dialog', async () => {
    resetDom();
    const mod = await freshModule();
    mountComposer('draft: ');
    const input = document.getElementById('message-input');
    input.selectionStart = input.selectionEnd = input.value.length;
    const modal = await openManager(mod, [snippet(7, 'greeting', 'Hello there')]);

    modal.querySelector('[data-action="insert"]').click();

    assert.equal(input.value, 'draft: Hello there');
    assert.equal(modal.classList.contains('hidden'), true);
});

test('Edit fills the form and Update sends only the owned id', async () => {
    resetDom();
    const mod = await freshModule();
    const calls = stubApi({
        listSnippets: async () => ({ snippets: [snippet(9, 'old name', 'old text')] }),
    });
    await mod.showSnippetsModal();
    const modal = document.getElementById('snippets-modal');

    modal.querySelector('[data-action="edit"]').click();
    assert.equal(modal.querySelector('#snippet-name-input').value, 'old name');
    assert.equal(modal.querySelector('#snippet-content-input').value, 'old text');
    assert.equal(modal.querySelector('#snippets-form-title').textContent, 'Edit snippet');

    modal.querySelector('#snippet-name-input').value = 'new name';
    modal.querySelector('#snippet-content-input').value = 'new text';
    modal.querySelector('#snippets-form').dispatchEvent(
        new window.Event('submit', { bubbles: true, cancelable: true }),
    );
    await new Promise((resolve) => { setTimeout(resolve, 0); });

    assert.deepEqual(calls.update, [
        { id: '9', data: { name: 'new name', content: 'new text' } },
    ]);
    assert.equal(modal.querySelector('#snippets-form-title').textContent, 'New snippet');
});

test('Delete calls the API for that id and refreshes the list', async () => {
    resetDom();
    const mod = await freshModule();
    let deleted = null;
    let listCalls = 0;
    stubApi({
        listSnippets: async () => {
            listCalls += 1;
            return { snippets: [snippet(4, 'gone', 'text')] };
        },
        deleteSnippet: async (id) => { deleted = id; return { success: true }; },
    });
    await mod.showSnippetsModal();
    const modal = document.getElementById('snippets-modal');
    const before = listCalls;

    modal.querySelector('[data-action="delete"]').click();
    await new Promise((resolve) => { setTimeout(resolve, 0); });

    assert.equal(deleted, '4');
    assert.ok(listCalls > before, 'the list is re-read after a delete');
});

test('Save as snippet seeds name and content from the message', async () => {
    resetDom();
    const mod = await freshModule();
    stubApi();
    await mod.saveMessageAsSnippet({ content: 'First line of the reply\nmore detail' });
    const modal = document.getElementById('snippets-modal');
    assert.equal(modal.querySelector('#snippet-name-input').value, 'First line of the reply');
    assert.equal(
        modal.querySelector('#snippet-content-input').value,
        'First line of the reply\nmore detail',
    );
});

test('API text is rendered as text, never as markup', async () => {
    resetDom();
    const mod = await freshModule();
    const hostile = '<img src=x onerror="window.pwned=1">';
    const modal = await openManager(mod, [snippet(5, hostile, hostile)]);
    assert.equal(modal.querySelector('#snippets-list img'), null);
    assert.equal(
        modal.querySelector('.feature-item-title').textContent,
        hostile,
    );
});

test('an empty message is not offered as a snippet', async () => {
    resetDom();
    const mod = await freshModule();
    stubApi();
    await mod.saveMessageAsSnippet({ content: '   ' });
    assert.equal(document.getElementById('snippets-modal'), null);
});
