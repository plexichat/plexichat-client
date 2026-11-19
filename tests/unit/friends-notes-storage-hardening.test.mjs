import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// Personal notes are restored from localStorage / a JSON cloud setting. The
// parsed shape is attacker-influenced (or at least corruptible), so the reader
// must never hand a non-array or malformed entries to `notes.map()` and the
// writer must bound the list. Each test uses a cache-busted import because the
// module keeps its normalised copy in a private `_personalNotesCache`.
register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;
globalThis.escapeHtml = escapeHtml;
globalThis.escapeAttribute = escapeAttribute;
globalThis.formatTimestamp = () => 'just now';
globalThis.getAvatarColor = () => '#123456';
globalThis.AppState = { currentUser: { id: '1', username: 'me' } };
// The cloud read is a no-op here; these tests exercise the local store.
globalThis.PlexiAPI = {
    getSetting: async () => ({ value: null }),
    setSetting: async () => ({}),
};

// Notes are now namespaced per account; this suite runs as user id "1", so
// that is the key the reader/writer must use. The assertions below are unchanged.
const STORAGE_KEY = 'plexichat_personal_notes:1';
const freshNotes = (tag) => import(`../../src/js/friends/notes/index.js?v=${tag}`);

test('a non-array stored value is ignored instead of reaching notes.map()', async () => {
    for (const [tag, raw] of [
        ['object', '{"id":"note-x","content":"hi"}'],
        ['string', '"just a string"'],
        ['null', 'null'],
    ]) {
        localStorage.setItem(STORAGE_KEY, raw);
        const notes = await freshNotes(tag);
        assert.deepEqual(notes.getPersonalNotes(), [], `${tag} must normalise to []`);
    }
});

test('malformed entries are dropped and well-formed ones are normalised', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([
        null,
        'a string',
        42,
        { content: 'no id' },
        { id: 'no-content' },
        { id: 'good', content: 'hello', created_at: '1704067200000', edited_at: undefined },
    ]));
    const { getPersonalNotes } = await freshNotes('entries');
    assert.deepEqual(getPersonalNotes(), [{
        id: 'good',
        content: 'hello',
        created_at: 1704067200000,
        edited_at: null,
    }]);
});

test('saving bounds the list and keeps the newest notes', async () => {
    const { MAX_PERSONAL_NOTES, savePersonalNotes, getPersonalNotes } = await freshNotes('cap');
    const many = Array.from({ length: MAX_PERSONAL_NOTES + 50 }, (_, i) => ({
        id: `n${i}`,
        content: 'x',
        created_at: i,
        edited_at: null,
    }));

    savePersonalNotes(many);

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    assert.equal(stored.length, MAX_PERSONAL_NOTES);
    assert.equal(getPersonalNotes().length, MAX_PERSONAL_NOTES);
    assert.equal(stored[0].id, 'n50');
    assert.equal(stored.at(-1).id, `n${MAX_PERSONAL_NOTES + 49}`);
});

test('a poisoned store renders without throwing and note content stays escaped', async () => {
    document.body.innerHTML = '<div id="messages-list"></div>';
    localStorage.setItem(STORAGE_KEY, JSON.stringify([
        null,
        { id: 'n1', content: '<img src=x onerror=alert(1)>', created_at: 1000, edited_at: null },
    ]));
    const { loadPersonalNotes } = await freshNotes('render');

    await loadPersonalNotes();

    const html = document.getElementById('messages-list').innerHTML;
    assert.match(html, /n1/);
    assert.doesNotMatch(html, /<img src=x onerror=alert\(1\)>/, 'content must be HTML-escaped');
    assert.doesNotMatch(html, /no-messages/, 'the valid note must still render');
});
