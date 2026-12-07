// Regression test for the personal-notes render wiring optimization.
//
// loadPersonalNotes() used to run a linear notes.find(n => n.id === id) for
// every rendered DOM node -- O(n^2) on open with up to MAX_PERSONAL_NOTES
// notes. The wiring now indexes the exact notes snapshot in a Map first, then
// resolves each element in O(1). This test exercises the real exported
// loadPersonalNotes() and asserts that every rendered note is still wired to
// the correct note object (and never to another account's notes), which is the
// correctness contract the optimization must preserve.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// Globals the notes renderer reads without importing (window bridges).
globalThis.getAvatarColor = () => '#5865f2';
globalThis.formatTimestamp = () => 'Jan 1';
globalThis.showToast = () => {};

globalThis.AppState = { currentUser: { id: 'u1', username: 'alice' }, editingMessage: null };
globalThis.PlexiAPI = {
    // Cloud sync must short-circuit so getPersonalNotes() drives the render.
    getSetting: async () => ({ value: null }),
    setSetting: async () => ({}),
};

const notesModule = await import('../../src/js/friends/notes/index.js');
const { savePersonalNotes, loadPersonalNotes, personalNotesStorageKey } = notesModule;

function note(id, content) {
    return { id, content, created_at: 1, edited_at: null };
}

function switchUser(id) {
    globalThis.AppState.currentUser = id === null ? null : { id, username: String(id) };
}

function setMarkup() {
    document.body.innerHTML = '<div id="messages-list"></div><input id="message-input" />';
}

beforeEach(() => {
    localStorage.clear();
    globalThis.AppState.editingMessage = null;
    // Re-anchor the module-private owner/cache on a clean identity.
    switchUser(null);
    switchUser('u1');
});

test('every rendered note is wired to its own note object', async () => {
    const many = Array.from({ length: 200 }, (_, i) => note(`note-${i}`, `body ${i}`));
    setMarkup();
    savePersonalNotes(many);
    await loadPersonalNotes();

    const rendered = [...document.querySelectorAll('#messages-list .message')];
    assert.equal(rendered.length, many.length, 'all notes should render');

    for (const el of rendered) {
        const expectedId = el.dataset.messageId;
        globalThis.AppState.editingMessage = null;
        el.querySelector('.edit-btn').click();
        assert.equal(
            globalThis.AppState.editingMessage?.id,
            expectedId,
            `element ${expectedId} must be wired to the matching note`,
        );
        assert.equal(
            globalThis.AppState.editingMessage?.content,
            `body ${expectedId.slice('note-'.length)}`,
            'the wired note must carry the right payload',
        );
    }
});

test('a re-open after an account switch wires only the new account notes', async () => {
    setMarkup();
    savePersonalNotes([note('a1', 'alice private')]);
    await loadPersonalNotes();
    assert.equal(document.querySelectorAll('#messages-list .message').length, 1);

    switchUser('u2');
    savePersonalNotes([note('b1', 'bob private'), note('b2', 'bob second')]);
    await loadPersonalNotes();

    const rendered = [...document.querySelectorAll('#messages-list .message')];
    assert.deepEqual(rendered.map((el) => el.dataset.messageId).sort(), ['b1', 'b2']);
    for (const el of rendered) {
        globalThis.AppState.editingMessage = null;
        el.querySelector('.edit-btn').click();
        assert.match(globalThis.AppState.editingMessage?.content ?? '', /^bob/, 'no alice data leaks');
    }
    // Alice's data is untouched under her own namespace.
    assert.match(localStorage.getItem(personalNotesStorageKey('u1')), /alice private/);
});

test('duplicate ids keep first-wins wiring like the old Array.find', async () => {
    setMarkup();
    // savePersonalNotes dedups by overwriting on merge only for cloud; local
    // list can still contain duplicates before normalization trims it. Keep
    // this case small and assert the DOM wiring resolves deterministically.
    savePersonalNotes([note('dup', 'first'), note('dup', 'second')]);
    await loadPersonalNotes();

    const rendered = [...document.querySelectorAll('#messages-list .message')];
    assert.equal(rendered.length, 2);
    for (const el of rendered) {
        globalThis.AppState.editingMessage = null;
        el.querySelector('.edit-btn').click();
        assert.equal(globalThis.AppState.editingMessage?.id, 'dup');
        assert.equal(globalThis.AppState.editingMessage?.content, 'first', 'first note wins');
    }
});
