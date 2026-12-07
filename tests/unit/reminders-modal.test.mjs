// The reminders dialog lists the signed-in user's reminders soonest-first
// (server order), marks rows whose instant has passed as due, dismisses a
// reminder through DELETE and returns to the empty state after the last
// one, and jumps to the reminded message on row activation.
//
// Assertions are scalar (row counts, class flags, captured API arguments).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;
globalThis.Node = window.Node;
globalThis.Event = window.Event;

globalThis.AppState = { currentChannel: { id: 'chan-1' } };
window.AppState = globalThis.AppState;
window.showToast = () => {};
window.scrollToMessage = () => {};

const dismissed = [];
let listResult = [];
globalThis.PlexiAPI = {
    listReminders: async () => listResult,
    dismissReminder: async (id) => { dismissed.push(String(id)); return { success: true }; },
};
window.PlexiAPI = globalThis.PlexiAPI;

const { showRemindersModal } = await import('../../src/js/features/reminders.js');

function resetModal() {
    document.getElementById('reminders-modal')?.remove();
}

function listEl() {
    return document.getElementById('reminders-list');
}

test('empty list renders the empty state', async () => {
    resetModal();
    dismissed.length = 0;
    listResult = { reminders: [] };

    await showRemindersModal();

    assert.ok(document.getElementById('reminders-modal'), 'modal exists');
    assert.equal(listEl().querySelectorAll('.feature-list-item').length, 0);
    assert.match(listEl().textContent, /No reminders yet/);
    assert.match(listEl().textContent, /Remind me/);
});

test('due rows are marked and dismissing the last row restores the empty state', async () => {
    resetModal();
    dismissed.length = 0;
    const past = Date.now() - 60_000;
    const future = Date.now() + 3_600_000;
    listResult = {
        reminders: [
            {
                id: 'r-due', message_id: '100', conversation_id: '900',
                channel_id: 'chan-9', channel_name: 'General',
                content_preview: 'due one', due_at: past, due: true,
            },
            {
                id: 'r-future', message_id: '101', conversation_id: '900',
                channel_id: 'chan-9', channel_name: 'General',
                content_preview: 'future one', due_at: future, due: false,
            },
        ],
    };

    await showRemindersModal();

    const rows = listEl().querySelectorAll('.feature-list-item');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].classList.contains('is-due'), true, 'past-due row is marked due');
    assert.equal(rows[1].classList.contains('is-due'), false, 'future row is not marked due');
    assert.match(rows[0].textContent, /Due/);
    assert.match(rows[0].textContent, /General/);
    assert.match(rows[0].textContent, /due one/);

    // Dismiss the future reminder, then the due one.
    for (const id of ['r-future', 'r-due']) {
        const btn = listEl().querySelector(`.feature-item-remove[data-reminder-id="${id}"]`);
        assert.ok(btn, `dismiss control for ${id}`);
        btn.click();
        // Let the delegated async handler settle.
        await new Promise((resolve) => setImmediate(resolve));
        await new Promise((resolve) => setImmediate(resolve));
    }

    assert.deepEqual(dismissed, ['r-future', 'r-due']);
    assert.equal(listEl().querySelectorAll('.feature-list-item').length, 0);
    assert.match(listEl().textContent, /No reminders yet/);
});

test('activating a row jumps: channel switch then scroll to the message', async () => {
    resetModal();
    dismissed.length = 0;
    const selected = [];
    const scrolled = [];
    window.selectChannel = async (id) => { selected.push(String(id)); };
    window.scrollToMessage = (id) => { scrolled.push(String(id)); };
    listResult = {
        reminders: [
            {
                id: 'r-jump', message_id: '777', conversation_id: '900',
                channel_id: 'chan-9', channel_name: 'General',
                content_preview: 'jump target', due_at: Date.now() + 60_000, due: false,
            },
        ],
    };

    await showRemindersModal();
    listEl().querySelector('.feature-list-item').click();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));

    assert.deepEqual(selected, ['chan-9'], 'switches to the reminder channel first');
    assert.deepEqual(scrolled, ['777'], 'then scrolls to the message');
});
