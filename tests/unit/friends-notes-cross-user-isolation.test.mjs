// Personal notes used to live at one global localStorage key, so an account
// switch in the same tab leaked the previous account's notes (and overwrote
// them). Notes are now namespaced per account, and the module-private cache /
// cloud-loaded flag are reset when the signed-in identity changes.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

globalThis.AppState = { currentUser: { id: '1', username: 'alice' } };
globalThis.PlexiAPI = {
    getSetting: async () => ({ value: null }),
    setSetting: async () => ({}),
};

const notes = await import('../../src/js/friends/notes/index.js');
const { PERSONAL_NOTES_KEY, personalNotesStorageKey } = notes;

function switchUser(id) {
    globalThis.AppState.currentUser = id === null ? null : { id, username: String(id) };
}

function note(id, content) {
    return { id, content, created_at: 1, edited_at: null };
}

beforeEach(() => {
    localStorage.clear();
    // Force the private cache to re-anchor on a fresh identity even if the
    // previous test ended on the same user id.
    switchUser(null);
    switchUser('1');
});

test('notes saved by one account are not exposed to another account', () => {
    notes.savePersonalNotes([note('a1', 'alice private note')]);
    const aliceKey = personalNotesStorageKey('1');
    assert.match(localStorage.getItem(aliceKey), /alice private note/);

    switchUser('2');
    assert.deepEqual(
        notes.getPersonalNotes(),
        [],
        'user B must not see user A notes',
    );
    // A's data is untouched under A's own key.
    assert.match(localStorage.getItem(aliceKey), /alice private note/);
    assert.equal(localStorage.getItem(personalNotesStorageKey('2')), null);
});

test('each account keeps its own notes across switches', () => {
    notes.savePersonalNotes([note('a1', 'alice')]);
    switchUser('2');
    assert.deepEqual(notes.getPersonalNotes(), []);
    notes.savePersonalNotes([note('b1', 'bob')]);

    switchUser('1');
    assert.deepEqual(notes.getPersonalNotes(), [note('a1', 'alice')]);
    switchUser('2');
    assert.deepEqual(notes.getPersonalNotes(), [note('b1', 'bob')]);
});

test('the cloud-loaded flag is reset so a new account re-fetches its setting', () => {
    notes.setPersonalNotesLoaded(true);
    assert.equal(notes.isPersonalNotesLoaded(), true);
    switchUser('2');
    assert.equal(
        notes.isPersonalNotesLoaded(),
        false,
        'a new account must re-read its own cloud notes',
    );
});

test('in-memory notes are dropped on account switch even when storage throws', () => {
    notes.savePersonalNotes([note('a1', 'alice')]);
    switchUser('2');
    const original = globalThis.localStorage;
    try {
        globalThis.localStorage = {
            getItem() { throw new Error('SecurityError'); },
            setItem() { throw new Error('SecurityError'); },
        };
        assert.deepEqual(notes.getPersonalNotes(), []);
    } finally {
        globalThis.localStorage = original;
    }
});

test('a legacy global list is migrated to the current account once', () => {
    localStorage.setItem(PERSONAL_NOTES_KEY, JSON.stringify([
        { id: 'legacy', content: 'old note', created_at: 1 },
    ]));
    assert.deepEqual(notes.getPersonalNotes(), [note('legacy', 'old note')]);
    // Migration writes A's own key and drops the shared legacy key.
    assert.match(localStorage.getItem(personalNotesStorageKey('1')), /old note/);
    assert.equal(localStorage.getItem(PERSONAL_NOTES_KEY), null);

    // A later account cannot inherit the legacy list because it was removed.
    switchUser('2');
    assert.deepEqual(notes.getPersonalNotes(), []);
});

test('an anonymous session cannot read a signed-in account notes', () => {
    notes.savePersonalNotes([note('a1', 'alice')]);
    switchUser(null);
    assert.deepEqual(notes.getPersonalNotes(), []);
});

test('a crafted user id cannot collide with another account namespace', () => {
    notes.savePersonalNotes([note('a1', 'alice')]);
    // An id containing a separator must land under its own encoded key, never
    // under user "1"'s key.
    switchUser('1:owner');
    assert.deepEqual(notes.getPersonalNotes(), []);
    assert.equal(localStorage.getItem(personalNotesStorageKey('1:owner')), null);
    assert.match(localStorage.getItem(personalNotesStorageKey('1')), /alice/);
});
