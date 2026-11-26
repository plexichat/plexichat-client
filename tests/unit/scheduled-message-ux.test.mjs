// Usability regressions for the scheduled-message composer and list:
//   * the date input's `min` must be the LOCAL day, not the UTC day from
//     toISOString() (off by one for users away from UTC near midnight);
//   * the form must validate the same 1-minute / 7-day window as the server,
//     instead of accepting any future instant and failing at the API;
//   * a non-pending row must not offer a cancel button that is guaranteed to
//     fail with "Failed to cancel".
//
// Assertions are scalar / text based so happy-dom DOM objects are never
// deep-diffed (see scripts/run-node-test.mjs for why that matters).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// Pin a zone west of UTC so the local-vs-UTC bug is observable. Node applies
// process.env.TZ to Date immediately; restore it after the suite.
const nodeProcess = globalThis.process;
const ORIGINAL_TZ = nodeProcess.env.TZ;
nodeProcess.env.TZ = 'America/Los_Angeles';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Node = win.Node;
globalThis.Event = win.Event;

const state = { toasts: [], created: [], messages: [] };

globalThis.AppState = {
    currentChannel: { id: 'chan-1' },
    currentUser: { id: 'user-1' },
};
win.AppState = globalThis.AppState;

globalThis.PlexiAPI = {
    async listScheduledMessages() {
        return { scheduled_messages: state.messages };
    },
    async createScheduledMessage(channelId, content, at) {
        state.created.push({ channelId, content, at });
        return { id: 'new-sched' };
    },
    async cancelScheduledMessage(id) {
        return { success: true, id: String(id) };
    },
};
win.PlexiAPI = globalThis.PlexiAPI;

const showToast = (message, type) => { state.toasts.push({ message, type }); };
globalThis.showToast = showToast;
win.showToast = showToast;

await import('../../src/js/ui/bounded-list.js');
const scheduled = await import('../../src/js/features/scheduled.js');

// Create the cached modal once; every test reuses it rather than clearing the
// body (clearing would detach the cached nodes and their bound handlers).
await scheduled.showScheduledMessagesModal();

const pad = (n) => String(n).padStart(2, '0');
function inputParts(date) {
    return {
        date: scheduled.localDateInputValue(date),
        time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
    };
}

function openForm() {
    scheduled.showCreateScheduledMessageForm();
    return document.getElementById('create-scheduled-form');
}

function fillForm(content, target) {
    const form = openForm();
    form.querySelector('#sched-msg-content').value = content;
    const parts = inputParts(target);
    form.querySelector('#sched-msg-date').value = parts.date;
    form.querySelector('#sched-msg-time').value = parts.time;
    return form;
}

function lastToast() {
    return state.toasts.length ? state.toasts[state.toasts.length - 1].message : '';
}

const flush = () => new Promise((resolve) => { globalThis.setImmediate(resolve); });

test('date min is the local calendar day, not the UTC day', () => {
    // 23:30 on Nov 25 in Los Angeles is already Nov 26 in UTC.
    const lateLocal = new Date(2026, 10, 25, 23, 30, 0);
    assert.equal(scheduled.localDateInputValue(lateLocal), '2026-11-25');
    assert.equal(lateLocal.toISOString().split('T')[0], '2026-11-26');
});

test('the modal names the time zone used for entry and display', () => {
    const modal = document.getElementById('scheduled-messages-modal');
    assert.match(modal.textContent,
        /Times are entered and shown in your local time zone \(America\/Los Angeles\)/);
});

test('the form seeds its date min from local time', () => {
    state.toasts.length = 0;
    const form = openForm();
    const min = form.querySelector('#sched-msg-date').getAttribute('min');
    assert.equal(min, scheduled.localDateInputValue(new Date()));
});

test('validation rejects times inside the 1-minute / 7-day server window', async () => {
    const realNow = Date.now;
    // Fixed at 12:00 local so minute-truncated input values stay deterministic.
    const fixedNow = new Date(2026, 10, 25, 12, 0, 0).getTime();
    Date.now = () => fixedNow;
    try {
        state.toasts.length = 0;
        state.created.length = 0;

        fillForm('too soon', new Date(fixedNow + 30_000));
        document.getElementById('submit-sched-btn').click();
        await flush();
        assert.equal(state.created.length, 0, '30-second-ahead message is not sent');
        assert.match(lastToast(), /at least 1 minute/);

        fillForm('too far', new Date(fixedNow + 8 * 24 * 3600_000));
        document.getElementById('submit-sched-btn').click();
        await flush();
        assert.equal(state.created.length, 0, '8-day-ahead message is not sent');
        assert.match(lastToast(), /at most 7 days/);
    } finally {
        Date.now = realNow;
    }
});

test('a valid time is submitted as local epoch milliseconds', async () => {
    const realNow = Date.now;
    const fixedNow = new Date(2026, 10, 25, 12, 0, 0).getTime();
    Date.now = () => fixedNow;
    try {
        state.toasts.length = 0;
        state.created.length = 0;
        const form = fillForm('hello', new Date(fixedNow + 3600_000));
        form.querySelector('#submit-sched-btn').click();
        await flush();
        await flush();

        assert.equal(state.created.length, 1);
        assert.equal(state.created[0].at, fixedNow + 3600_000);
        assert.equal(document.getElementById('create-scheduled-form'), null,
            'the form closes after a successful schedule');
    } finally {
        Date.now = realNow;
    }
});

test('non-pending rows show a status label instead of a failing cancel button', async () => {
    state.toasts.length = 0;
    state.messages = [
        { id: 'p-1', content: 'still pending', scheduled_at: Date.now() + 3600_000, status: 'pending' },
        { id: 's-1', content: 'already sent', scheduled_at: Date.now() + 7200_000, status: 'sent' },
    ];
    await scheduled.showScheduledMessagesModal();

    const list = document.getElementById('scheduled-messages-list');
    const rows = [...list.querySelectorAll('.feature-list-item')];
    assert.equal(rows.length, 2);
    const pendingRow = rows.find((row) => row.dataset.scheduledId === 'p-1');
    const sentRow = rows.find((row) => row.dataset.scheduledId === 's-1');
    assert.ok(pendingRow.querySelector('.feature-item-remove'), 'pending row stays cancellable');
    assert.equal(sentRow.querySelector('.feature-item-remove'), null,
        'a sent row has no cancel button');
    assert.equal(sentRow.querySelector('.feature-item-status').textContent, 'Sent');
});

test.after(() => {
    if (ORIGINAL_TZ === undefined) delete nodeProcess.env.TZ;
    else nodeProcess.env.TZ = ORIGINAL_TZ;
});
