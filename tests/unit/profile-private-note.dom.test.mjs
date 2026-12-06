import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// Scalar/textContent assertions only (per lane protocol: no DOM deep-diff).

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const ME = '1000000000000000001';
const OTHER = '1000000000000000002';
const THIRD = '1000000000000000003';

globalThis.AppState = { currentUser: { id: ME, username: 'me' } };
globalThis.showToast = () => {};

const { initProfilePrivateNote } = await import(
    '../../src/js/friends/profile/private-note.js'
);

function tick() {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

function mountSection() {
    document.body.innerHTML =
        '<div id="profile-private-note-section" class="profile-private-note hidden" hidden></div>';
    return document.getElementById('profile-private-note-section');
}

function savedText() {
    return document.querySelector('[data-private-note-saved]')?.textContent ?? '';
}
function input() {
    return document.querySelector('[data-private-note-input]');
}
function saveBtn() {
    return document.querySelector('[data-private-note-save]');
}
function deleteBtn() {
    return document.querySelector('[data-private-note-delete]');
}
function statusText() {
    return document.querySelector('[data-private-note-status]')?.textContent ?? '';
}

test('shows the saved note for another user and enables delete', async () => {
    const section = mountSection();
    const calls = [];
    globalThis.PlexiAPI = {
        getPrivateNoteAboutUser: async (id) => {
            calls.push(id);
            return { id: '9', target_user_id: id, note: 'met at launch' };
        },
    };
    await initProfilePrivateNote(OTHER);
    assert.equal(calls.length, 1);
    assert.equal(calls[0], OTHER);
    assert.equal(section.hidden, false);
    assert.equal(savedText(), 'met at launch');
    assert.equal(input().value, 'met at launch');
    assert.equal(deleteBtn().disabled, false);
});

test('empty state when the caller has no note about the user', async () => {
    mountSection();
    globalThis.PlexiAPI = {
        getPrivateNoteAboutUser: async () => ({ id: null, note: null }),
    };
    await initProfilePrivateNote(OTHER);
    assert.match(savedText(), /No note yet/);
    assert.equal(input().value, '');
    assert.equal(deleteBtn().disabled, true);
});

test('own profile hides the section and never fetches a note', async () => {
    const section = mountSection();
    let fetched = false;
    globalThis.PlexiAPI = {
        getPrivateNoteAboutUser: async () => {
            fetched = true;
            return { note: 'should not load' };
        },
    };
    await initProfilePrivateNote(ME);
    assert.equal(fetched, false);
    assert.equal(section.hidden, true);
    assert.equal(section.querySelector('[data-private-note-input]'), null);
});

test('load failure keeps the empty state and reports in place', async () => {
    mountSection();
    globalThis.PlexiAPI = {
        getPrivateNoteAboutUser: async () => ({
            error: { code: 500, message: 'note backend down' },
        }),
    };
    await initProfilePrivateNote(OTHER);
    assert.match(savedText(), /No note yet/);
    assert.equal(statusText(), 'note backend down');
});

test('successful save updates the displayed note without a reload', async () => {
    mountSection();
    globalThis.PlexiAPI = {
        getPrivateNoteAboutUser: async () => ({ note: 'old note' }),
        savePrivateNoteAboutUser: async (id, note) => ({
            id: '9',
            target_user_id: id,
            note,
        }),
    };
    await initProfilePrivateNote(OTHER);
    input().value = 'new note';
    saveBtn().click();
    await tick();
    await tick();
    assert.equal(savedText(), 'new note');
    assert.equal(input().value, 'new note');
    assert.equal(statusText(), 'Note saved.');
});

test('failed save leaves the prior saved note displayed', async () => {
    mountSection();
    globalThis.PlexiAPI = {
        getPrivateNoteAboutUser: async () => ({ note: 'prior note' }),
        savePrivateNoteAboutUser: async () => ({
            error: { code: 500, message: 'save exploded' },
        }),
    };
    await initProfilePrivateNote(OTHER);
    input().value = 'unsaved draft';
    saveBtn().click();
    await tick();
    await tick();
    assert.equal(savedText(), 'prior note');
    assert.equal(input().value, 'prior note');
    assert.equal(statusText(), 'save exploded');
});

test('empty draft is not sent to the server', async () => {
    mountSection();
    let saved = false;
    globalThis.PlexiAPI = {
        getPrivateNoteAboutUser: async () => ({ note: null }),
        savePrivateNoteAboutUser: async () => {
            saved = true;
            return { note: 'x' };
        },
    };
    await initProfilePrivateNote(OTHER);
    input().value = '   ';
    saveBtn().click();
    await tick();
    assert.equal(saved, false);
    assert.match(statusText(), /Write a note/);
});

test('failed delete keeps the note; successful delete clears it', async () => {
    mountSection();
    let attempts = 0;
    globalThis.PlexiAPI = {
        getPrivateNoteAboutUser: async () => ({ note: 'keep me' }),
        deletePrivateNoteAboutUser: async () => {
            attempts += 1;
            return attempts === 1
                ? { error: { code: 500, message: 'delete exploded' } }
                : { success: true };
        },
    };
    await initProfilePrivateNote(OTHER);

    deleteBtn().click();
    await tick();
    await tick();
    assert.equal(savedText(), 'keep me');
    assert.equal(statusText(), 'delete exploded');

    deleteBtn().click();
    await tick();
    await tick();
    assert.match(savedText(), /No note yet/);
    assert.equal(input().value, '');
    assert.equal(deleteBtn().disabled, true);
});

test('a stale load for a previous user never paints over the current one', async () => {
    mountSection();
    let resolveSlow;
    const slow = new Promise((resolve) => {
        resolveSlow = resolve;
    });
    globalThis.PlexiAPI = {
        getPrivateNoteAboutUser: async (id) =>
            id === OTHER ? slow : { note: 'third user note' },
    };
    const first = initProfilePrivateNote(OTHER);
    await initProfilePrivateNote(THIRD);
    assert.equal(savedText(), 'third user note');
    resolveSlow({ note: 'stale other note' });
    await first;
    await tick();
    assert.equal(savedText(), 'third user note');
});
