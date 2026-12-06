// Regression: MessageState.voteOnPoll / changePollVote are the POST/PUT behind
// a poll option click (window.voteOnPoll / window.changePollVote). The UI-level
// guard in messages.js is a boolean local to one rendered row and is reset by
// every re-render (including a POLL_UPDATE frame or an account switch), so two
// callers can still issue the same vote while the first request is pending --
// duplicate POSTs and a stale tally. Guard per option keyed to the signed-in
// account and release in `finally` so a refused vote can be retried.
// Scalar / boolean assertions against a controlled promise gate only -- no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

await import('../../src/js/modules/messages/message-state.js');
const MessageState = win.MessageState;

const CHANNEL = 'poll-guard-channel';
const MESSAGE = 'm1';
const POLL = 'p1';
const OPTION = 'o1';

let voteCalls = [];
let toasts = [];

win.showToast = (message, type) => toasts.push({ message, type });
globalThis.showToast = win.showToast;

function signInAs(userId) {
    const message = {
        id: MESSAGE,
        poll: { id: POLL, options: [{ id: OPTION, text: 'A' }], total_votes: 0 },
        poll_results: null,
    };
    const state = {
        currentUser: userId == null ? null : { id: userId },
        currentChannel: { id: CHANNEL },
        messages: { [CHANNEL]: [message] },
    };
    globalThis.AppState = state;
    win.AppState = state;
    return message;
}

function setupVote(result) {
    voteCalls = [];
    toasts = [];
    const call = (kind) => (pollId, optionIds) => {
        voteCalls.push({ kind, pollId, optionIds: [...optionIds] });
        return Promise.resolve(result);
    };
    globalThis.PlexiAPI = {
        voteOnPoll: call('POST'),
        changeVoteOnPoll: call('PUT'),
    };
}

function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}

const settle = () => new Promise((r) => setImmediate(r));
const pendingSize = () => MessageState._voting?.size ?? 0;

test('rapid repeated voteOnPoll calls issue a single POST', async () => {
    signInAs('user-a');
    const gate = deferred();
    setupVote(gate.promise);

    const first = MessageState.voteOnPoll(MESSAGE, POLL, [OPTION]);
    const second = MessageState.voteOnPoll(MESSAGE, POLL, [OPTION]);
    const callsAfterDoubleClick = voteCalls.length;
    const guardedWhilePending = pendingSize();

    gate.resolve({ total_votes: 1, options: [], user_votes: [] });
    await Promise.all([first, second]);
    await settle();

    assert.equal(callsAfterDoubleClick, 1, 'a second vote while one is in flight must not POST again');
    assert.equal(guardedWhilePending, 1, 'the in-flight guard tracks the pending vote');
    assert.equal(pendingSize(), 0, 'the guard is released once the request settles');
});

test('rapid repeated changePollVote calls issue a single PUT', async () => {
    signInAs('user-a');
    const gate = deferred();
    setupVote(gate.promise);

    const first = MessageState.changePollVote(MESSAGE, POLL, [OPTION]);
    const second = MessageState.changePollVote(MESSAGE, POLL, [OPTION]);
    const callsAfterDoubleClick = voteCalls.length;

    gate.resolve({ total_votes: 1, options: [], user_votes: [] });
    await Promise.all([first, second]);
    await settle();

    assert.equal(callsAfterDoubleClick, 1, 'a second change-vote while one is in flight must not PUT again');
    assert.equal(voteCalls[0]?.kind, 'PUT', 'change-vote uses the PUT endpoint');
    assert.equal(pendingSize(), 0, 'the guard is released once the change-vote settles');
});

test('a refused vote releases the guard and surfaces the error', async () => {
    signInAs('user-stable');
    setupVote({ error: { message: 'permission denied' } });
    await MessageState.voteOnPoll(MESSAGE, POLL, [OPTION]);
    await settle();
    assert.equal(toasts.some((t) => t.type === 'error' && t.message.includes('permission denied')), true, 'failure is surfaced');
    assert.equal(pendingSize(), 0, 'a refused vote releases the guard so it can be retried');
});

test('different options are guarded independently', async () => {
    signInAs('user-a');
    const gate = deferred();
    setupVote(gate.promise);

    const first = MessageState.voteOnPoll(MESSAGE, POLL, [OPTION]);
    const other = MessageState.voteOnPoll(MESSAGE, POLL, ['o2']);
    const callsWhilePending = voteCalls.length;
    const guardedWhilePending = pendingSize();

    gate.resolve({ total_votes: 2, options: [], user_votes: [] });
    await Promise.all([first, other]);
    await settle();

    assert.equal(callsWhilePending, 2, 'a vote for a different option is not collapsed into the pending one');
    assert.equal(guardedWhilePending, 2, 'each option is tracked by its own guard key');
    assert.equal(pendingSize(), 0, 'both guards are released');
});

test('a pending vote guard does not leak across an account switch', async () => {
    signInAs('user-a');
    const gate = deferred();
    setupVote(gate.promise);

    const pending = MessageState.voteOnPoll(MESSAGE, POLL, [OPTION]);
    assert.equal(voteCalls.length, 1);
    assert.equal(pendingSize(), 1, 'user a has a pending vote');

    // Same-tab account switch: identical message / poll / option, new account.
    signInAs('user-b');
    const other = MessageState.voteOnPoll(MESSAGE, POLL, [OPTION]);
    assert.equal(voteCalls.length, 2, 'the new account may vote on the same poll');

    gate.resolve({ total_votes: 2, options: [], user_votes: [] });
    await Promise.all([pending, other]);
    await settle();
    assert.equal(pendingSize(), 0, 'both guards released');
});
