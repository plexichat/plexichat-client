// Usability regression: scheduling and cancelling a scheduled message are async
// round-trips, but both controls were fire-and-forget. A rapid double-click
// POSTed the same action twice and gave no visible acknowledgement until the
// request settled. Both controls must now fence repeat clicks while a request
// is in flight and expose an aria-busy/disabled state. Scalar/boolean
// assertions on stub elements only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const toasts = [];
window.showToast = (msg, tone) => { toasts.push([msg, tone]); };
globalThis.showToast = window.showToast;

const state = { currentChannel: { id: 'chan-1' }, currentUser: { id: 'user-1' } };
globalThis.AppState = state;
window.AppState = state;

let createGate = Promise.resolve({});
let cancelGate = Promise.resolve({});
let createCalls = 0;
let cancelCalls = 0;
const MESSAGES = [{ id: 's1', content: 'first', scheduled_at: 1718452800000 }];

globalThis.PlexiAPI = {
    listScheduledMessages: async () => ({ scheduled_messages: MESSAGES.map((m) => ({ ...m })) }),
    createScheduledMessage: (...args) => { createCalls++; return createGate; },
    cancelScheduledMessage: (...args) => { cancelCalls++; return cancelGate; },
};
window.PlexiAPI = globalThis.PlexiAPI;

await import('../../src/js/ui/bounded-list.js');
const { showCreateScheduledMessageForm, showScheduledMessagesModal } =
    await import('../../src/js/features/scheduled.js');

const settle = () => new Promise((r) => setImmediate(r));
const pad = (n) => String(n).padStart(2, '0');
const future = new Date(Date.now() + 3600_000);
// Use local calendar components: the date/time inputs are interpreted in the
// browser's local zone, so UTC-derived strings could land in the past away
// from UTC and make the form reject an otherwise-valid slot.
const futureDate = `${future.getFullYear()}-${pad(future.getMonth() + 1)}-${pad(future.getDate())}`;
const futureTime = `${pad(future.getHours())}:${pad(future.getMinutes())}`;

function openForm() {
    document.body.innerHTML = '<div id="scheduled-messages-list"></div>';
    showCreateScheduledMessageForm();
    document.getElementById('sched-msg-content').value = 'hello';
    document.getElementById('sched-msg-date').value = futureDate;
    document.getElementById('sched-msg-time').value = futureTime;
    return document.getElementById('submit-sched-btn');
}

function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}

test('double-clicking Schedule issues a single request', () => {
    createCalls = 0;
    createGate = new Promise(() => {}); // never settles: request stays in flight
    const btn = openForm();
    btn.click();
    btn.click();
    assert.equal(createCalls, 1, 'a second click while scheduling is in flight must not POST again');
});

test('the Schedule button exposes a busy state and clears it after settling', async () => {
    createCalls = 0;
    const d = deferred();
    createGate = d.promise;
    const btn = openForm();
    btn.click();
    assert.equal(btn.disabled, true, 'button is disabled while the request is in flight');
    assert.equal(btn.getAttribute('aria-busy'), 'true', 'busy state is exposed while in flight');
    d.resolve({});
    await settle();
    assert.equal(btn.disabled, false, 'button is re-enabled once the request settles');
    assert.equal(btn.getAttribute('aria-busy'), null, 'busy state is removed after settling');
});

test('double-clicking a row cancel issues a single request', async () => {
    cancelCalls = 0;
    cancelGate = new Promise(() => {});
    document.body.innerHTML = '';
    await showScheduledMessagesModal();
    const btn = document.querySelector('.feature-item-remove');
    assert.ok(btn, 'a cancel button renders');
    btn.click();
    btn.click();
    assert.equal(cancelCalls, 1, 'a second click while cancelling is in flight must not DELETE again');
});

test('the cancel button exposes a busy state and clears it after settling', async () => {
    cancelCalls = 0;
    const d = deferred();
    cancelGate = d.promise;
    document.body.innerHTML = '';
    await showScheduledMessagesModal();
    const btn = document.querySelector('.feature-item-remove');
    btn.click();
    assert.equal(btn.disabled, true, 'cancel button is disabled while in flight');
    assert.equal(btn.getAttribute('aria-busy'), 'true', 'cancel busy state is exposed');
    d.resolve({});
    await settle();
    assert.equal(cancelCalls, 1, 'one cancel request settled');
    // On success the row is rebuilt, so assert the busy flag is gone from the
    // remaining live controls rather than from the detached original.
    const remaining = document.querySelector('.feature-item-remove');
    assert.equal(remaining?.getAttribute('aria-busy') ?? null, null, 'no stale busy state remains');
});
