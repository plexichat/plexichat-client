// Usability regression: showScheduledMessagesModal() awaited
// PlexiAPI.listScheduledMessages(AppState.currentChannel.id) and then handed the
// result straight to the shared #scheduled-messages-modal. Because the modal is
// reused across channel switches (and same-tab account switches), a slow older
// GET could land last and open the modal full of the OLD channel's -- or the
// OLD account's -- scheduled messages over the newly selected context. Only a
// response for the still-active request, channel and account may paint.
//
// Scalar/boolean assertions only (rendered scheduled ids) -- no happy-dom DOM
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;
globalThis.showToast = () => {};
window.showToast = globalThis.showToast;

const A = 'channel-a';
const B = 'channel-b';

const state = {
    currentUser: { id: 'user-a' },
    currentChannel: { id: A },
};
globalThis.AppState = state;
window.AppState = state;

const scheduled = await import('../../src/js/features/scheduled.js');

/** Record only the ids handed to the bounded list renderer (scalar capture).
 *  Installed after the import because scheduled.js imports bounded-list.js,
 *  which installs its own window.BoundedList. */
let paints = [];
globalThis.BoundedList = window.BoundedList = {
    render: (_list, messages) => { paints.push((messages || []).map((m) => String(m.id))); },
    dispose: () => {},
};

const flush = () => new Promise((resolve) => { setImmediate(resolve); });

function installApi() {
    let resolveA;
    const pendingA = new Promise((resolve) => { resolveA = resolve; });
    globalThis.PlexiAPI = window.PlexiAPI = {
        listScheduledMessages: (cid) => (String(cid) === A
            ? pendingA
            : Promise.resolve({ scheduled_messages: [{ id: 'sched-b', content: 'B body' }] })),
    };
    return { settleA: () => resolveA({ scheduled_messages: [{ id: 'sched-a', content: 'A body' }] }) };
}

function reset() {
    document.getElementById('scheduled-messages-modal')?.remove();
    paints = [];
    state.currentUser.id = 'user-a';
    state.currentChannel = { id: A };
}

test('a scheduled fetch that lands after a newer request must not render', async () => {
    reset();
    const api = installApi();

    const first = scheduled.showScheduledMessagesModal(); // A, pending (oldest)
    state.currentChannel = { id: B };
    const second = scheduled.showScheduledMessagesModal(); // B, resolves now
    await second;
    await flush();
    assert.deepEqual(paints.flat(), ['sched-b'], 'the newest channel renders normally');

    api.settleA();
    await first;
    await flush();
    assert.equal(paints.flat().includes('sched-a'), false,
        'a stale in-flight response must never replace the newer result list');
});

test('a scheduled fetch that lands after the channel was switched away must not render', async () => {
    reset();
    const api = installApi();

    const pending = scheduled.showScheduledMessagesModal(); // A, pending
    state.currentChannel = { id: B }; // no new request, only a captured-channel check can catch this
    api.settleA();
    await pending;
    await flush();

    assert.equal(paints.flat().includes('sched-a'), false,
        'scheduled messages from the abandoned channel must not open the modal after the switch');
});

test('an in-flight scheduled fetch cannot paint into another account after a switch', async () => {
    reset();
    const api = installApi();

    const pending = scheduled.showScheduledMessagesModal(); // account A, pending
    state.currentUser.id = 'user-b'; // same-tab account switch
    api.settleA();
    await pending;
    await flush();

    assert.equal(paints.flat().includes('sched-a'), false,
        'account A results must not be shown after switching to account B');
});
