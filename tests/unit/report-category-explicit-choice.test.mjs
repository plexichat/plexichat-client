// UX regression: both report dialogs preselected the first category option
// ("Harassment") and never reset it, so a user who did not touch the select
// filed an accusation they never chose -- and the Report Message dialog kept
// the previous message's category on reopen. Category is now an explicit
// choice: a disabled placeholder is shown on every open and submit is blocked
// (with announced feedback) until one is picked.
// Scalar / attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
win.renderSpinner = () => '';
const avatarColor = () => '#123456';
globalThis.getAvatarColor = win.getAvatarColor = avatarColor;
globalThis.AppState = win.AppState = {
    currentUser: { id: 'user-me' },
    currentChannel: { id: 'chan-1' },
    currentServer: { id: 'server-1' },
};

await import('../../src/js/modules/messages/message-actions.js');
const { showReportUserModal, submitUserReport } = await import('../../src/js/friends/context-menu.js');
const MessageActions = win.MessageActions;

test('Report Message requires an explicit category and does not leak it across opens', async () => {
    const calls = [];
    const toasts = [];
    globalThis.PlexiAPI = win.PlexiAPI = {
        reportMessage: (...args) => { calls.push(args); return Promise.resolve({ success: true }); },
    };
    globalThis.showToast = win.showToast = (message) => { toasts.push(String(message)); };

    MessageActions.showReportMessageModal({ id: 'msg-1', author_id: 'user-1', content: 'first' });
    const select = document.getElementById('report-msg-category');
    assert.equal(select.value, '', 'no category is preselected on first open');

    document.getElementById('report-msg-reason').value = 'spammy';
    await MessageActions.submitMessageReport(document.getElementById('report-message-modal'));
    assert.equal(calls.length, 0, 'submit is blocked while the category is empty');
    assert.equal(select.getAttribute('aria-invalid'), 'true', 'the category select is flagged');
    assert.match(toasts.at(-1), /category/i, 'the block is announced');

    select.value = 'spam';
    await MessageActions.submitMessageReport(document.getElementById('report-message-modal'));
    assert.equal(calls.length, 1, 'submit proceeds once a category is chosen');
    assert.equal(calls[0][3], 'spam', 'the chosen category is sent');

    MessageActions.showReportMessageModal({ id: 'msg-2', author_id: 'user-2', content: 'second' });
    assert.equal(document.getElementById('report-msg-category').value, '', 'the next report starts empty again');
});

test('Report User requires an explicit category and does not leak it across opens', async () => {
    const calls = [];
    globalThis.PlexiAPI = win.PlexiAPI = {
        reportUser: (...args) => { calls.push(args); return Promise.resolve({ success: true }); },
    };
    globalThis.showToast = win.showToast = () => {};

    showReportUserModal('user-1', 'alice');
    const select = document.getElementById('report-user-category');
    assert.equal(select.value, '', 'no category is preselected on first open');

    document.getElementById('report-user-reason').value = 'spam account';
    await submitUserReport(document.getElementById('report-user-modal'));
    assert.equal(calls.length, 0, 'submit is blocked while the category is empty');
    assert.equal(select.getAttribute('aria-invalid'), 'true', 'the category select is flagged');
    assert.match(
        document.getElementById('report-user-category-error').textContent,
        /category/i,
        'the inline error names the missing choice',
    );

    select.value = 'spam';
    await submitUserReport(document.getElementById('report-user-modal'));
    assert.equal(calls.length, 1, 'submit proceeds once a category is chosen');
    assert.equal(calls[0][2], 'spam', 'the chosen category is sent');

    showReportUserModal('user-2', 'bob');
    assert.equal(document.getElementById('report-user-category').value, '', 'the next report starts empty again');
});
