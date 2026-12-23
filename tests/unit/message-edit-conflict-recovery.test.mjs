// Regression: a 409 EDIT_CONFLICT (CAS) surfaced only as a transient toast
// that told the user to copy their text and retry, but the composer offered no
// way to do either: the rendered message kept the stale CAS token (so every
// retry conflicted again) and the edit indicator still showed only Cancel.
// The conflict must refresh the token from the 409 body and offer Retry /
// Copy text while keeping the edited draft. Scalar/boolean/text assertions
// against controlled promises only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const AppState = {
    currentUser: { id: 'me' },
    currentChannel: { id: 'c1', channel_type: 'text' },
    messages: {},
    pendingAttachments: [], replyingTo: null, editingMessage: null,
};
globalThis.AppState = AppState;
win.AppState = AppState;

let toasts = [];
win.showToast = (message, type) => { toasts.push({ message, type }); };
globalThis.showToast = win.showToast;

await import('../../src/js/modules/messages/message-state.js');
const MessageState = win.MessageState;

// messages.js owns the edit indicator, but its bridge bails out unless the
// message module targets exist.
win.MessageUI = {};
win.MessageScroller = {};
await import('../../src/js/messages.js');
const realShowEditConflict = win.showEditConflict;

const MESSAGE = 'm1';

function resetChannel(editedAt = null) {
    toasts = [];
    AppState.currentChannel = { id: 'c1', channel_type: 'text' };
    AppState.editingMessage = null;
    AppState.messages = {
        c1: [{ id: MESSAGE, content: 'old', created_at: 1, edited_at: editedAt }],
    };
}

function setMarkup() {
    win.document.body.innerHTML =
        '<div id="message-input-container">' +
            '<div class="message" data-message-id="m1" tabindex="0">row</div>' +
            '<form id="message-form"><textarea id="message-input"></textarea></form>' +
        '</div>';
}

test('a 409 refreshes the CAS token and hands the conflict to the edit UI', async () => {
    resetChannel();
    const conflicts = [];
    win.showEditConflict = (info) => { conflicts.push(info); return true; };
    const patches = [];
    globalThis.PlexiAPI = {
        editMessage: (channelId, messageId, content, expectedEditedAt) => {
            patches.push({ content, expectedEditedAt });
            return Promise.resolve({
                error: {
                    code: 'EDIT_CONFLICT',
                    message: 'Message was modified by another request; refresh and retry',
                    expected_edited_at: 1,
                    actual_edited_at: 222,
                },
            });
        },
    };

    const result = await MessageState.editMessage(MESSAGE, 'mine');

    assert.equal(result, null, 'a refused edit signals failure to the composer');
    assert.equal(conflicts.length, 1, 'the conflict reaches the edit UI');
    assert.equal(String(conflicts[0].actualEditedAt), '222',
        'the UI receives the server CAS token');
    assert.equal(String(AppState.messages.c1[0].edited_at), '222',
        'the rendered message now carries the server CAS token');
    assert.equal(toasts.some((t) => /changed while you were editing/i.test(t.message)), false,
        'the persistent indicator replaces the transient toast when it takes over');

    // A deliberate retry must use the fresh token instead of conflicting forever.
    globalThis.PlexiAPI.editMessage = (channelId, messageId, content, expectedEditedAt) => {
        patches.push({ content, expectedEditedAt });
        return Promise.resolve({ id: MESSAGE, channel_id: 'c1', content, edited_at: 333 });
    };
    const retried = await MessageState.editMessage(MESSAGE, 'mine');
    assert.equal(String(patches.at(-1).expectedEditedAt), '222',
        'the retry sends the refreshed CAS token');
    assert.equal(retried?.id, MESSAGE, 'the retry is accepted');
});

test('the conflict indicator offers Retry and Copy text and keeps the draft', () => {
    resetChannel();
    setMarkup();
    win.showEditConflict = realShowEditConflict;
    const input = win.document.getElementById('message-input');
    const form = win.document.getElementById('message-form');
    win.startEditMessage({ id: MESSAGE, content: 'my edit' });
    input.value = 'my edit, revised';
    let submits = 0;
    form.addEventListener('submit', (e) => { e.preventDefault(); submits += 1; });
    const copied = [];
    win.copyToClipboard = (text) => { copied.push(text); return Promise.resolve(true); };

    const handled = win.showEditConflict({ messageId: MESSAGE, channelId: 'c1', actualEditedAt: 222 });

    assert.equal(handled, true, 'the still-open edit owns the conflict notice');
    const indicator = win.document.querySelector('.edit-indicator');
    assert.ok(indicator, 'the edit indicator stays open');
    assert.match(indicator.textContent, /changed while you were editing/i);
    assert.equal(indicator.getAttribute('role'), 'alert',
        'the conflict is announced assertively');
    const retry = indicator.querySelector('.edit-conflict-retry');
    const copy = indicator.querySelector('.edit-conflict-copy');
    assert.ok(retry && copy, 'both recovery actions are rendered');
    assert.equal(AppState.editingMessage?.id, MESSAGE, 'the edit state survives the conflict');
    assert.equal(input.dataset.editId, MESSAGE, 'the composer still targets the message');

    copy.click();
    assert.deepEqual(copied, ['my edit, revised'],
        'Copy text copies the edited draft verbatim');
    retry.click();
    assert.equal(submits, 1, 'Retry resubmits through the composer');
    assert.equal(input.value, 'my edit, revised',
        'the edited text is never discarded by a conflict');
});

test('a conflict that no longer matches the open edit falls back to the toast', async () => {
    resetChannel();
    setMarkup();
    win.showEditConflict = realShowEditConflict;
    // No edit is open (the channel switched while the PATCH was in flight),
    // so the UI cannot take over and the toast must still be shown.
    globalThis.PlexiAPI = {
        editMessage: () => Promise.resolve({ error: { code: 409, message: 'EDIT_CONFLICT' } }),
    };

    await MessageState.editMessage(MESSAGE, 'mine');

    assert.equal(toasts.some((t) => t.type === 'error' && /changed while you were editing/i.test(t.message)), true,
        'a torn-down edit still gets the conflict toast');
});
