// Remaining message-row wins: author presence is a memoized derived selector
// (one linear scan per author per burst, not per rendered row), and a whole
// presence burst patches dots with a single DOM query. Counts only, no timing.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const relationships = Array.from({ length: 200 }, (_, i) => ({
    user_id: 'u' + i,
    presence: { status: i === 1 ? 'idle' : 'offline' },
}));
const members = Array.from({ length: 200 }, (_, i) => ({
    user_id: 'm' + i,
    presence: { status: 'dnd' },
}));
const state = {
    currentUser: { id: 'me' },
    currentServer: { id: 'g1' },
    relationships,
    members: { g1: members },
};
globalThis.AppState = state;
window.AppState = state;

await import('../../src/js/modules/messages/message-state.js');
await import('../../src/js/modules/messages/message-ui.js');
const MessageState = window.MessageState;
const MessageUI = window.MessageUI;

let relFinds = 0;
let memberFinds = 0;
const realRelFind = relationships.find;
const realMemberFind = members.find;
relationships.find = function (...args) { relFinds += 1; return realRelFind.apply(this, args); };
members.find = function (...args) { memberFinds += 1; return realMemberFind.apply(this, args); };

test('repeated presence lookups resolve once per author, not once per row', () => {
    MessageState.invalidatePresenceMemo();
    relFinds = 0;
    memberFinds = 0;
    assert.equal(MessageState.getAuthorPresence('u1'), 'idle');
    assert.equal(relFinds, 1, 'the first lookup scans the relationship list');

    for (let i = 0; i < 100; i += 1) {
        assert.equal(MessageState.getAuthorPresence('u1'), 'idle');
    }
    assert.equal(relFinds, 1, '100 more lookups reuse the memo');
    assert.equal(memberFinds, 0, 'a relationship hit never scans the member list');
    assert.equal(MessageState.getAuthorPresence('m3'), 'dnd');
    assert.equal(memberFinds, 1, 'a member-only author scans members exactly once');
});

test('single-author invalidation observes new presence without rescanning peers', () => {
    assert.equal(MessageState.getAuthorPresence('u1'), 'idle');
    relationships[1].presence.status = 'dnd';
    MessageState.invalidatePresenceMemo('u1');

    const before = relFinds;
    assert.equal(MessageState.getAuthorPresence('u1'), 'dnd');
    assert.equal(relFinds, before + 1, 'only the invalidated author rescans');

    MessageState.getAuthorPresence('u0'); // warm a peer before measuring it
    const peers = relFinds;
    assert.equal(MessageState.getAuthorPresence('u0'), 'offline');
    assert.equal(relFinds, peers, 'other cached authors stay cached');
});

test('the presence memo is bounded and fully clearable', () => {
    const oldCap = MessageState.PRESENCE_MEMO_MAX;
    MessageState.PRESENCE_MEMO_MAX = 4;
    MessageState.invalidatePresenceMemo();
    try {
        for (let i = 0; i < 25; i += 1) MessageState.getAuthorPresence('x' + i);
        assert.equal(MessageState._presenceMemo.size, 4, 'memo never grows past its cap');
        MessageState.invalidatePresenceMemo();
        assert.equal(MessageState._presenceMemo.size, 0);
    } finally {
        MessageState.PRESENCE_MEMO_MAX = oldCap;
        MessageState.invalidatePresenceMemo();
    }
});

test('a Set refresh scans the message list once and patches only matching dots', () => {
    document.body.innerHTML = `
        <div id="messages-list">
            <div class="message" data-author-id="u0"><span class="presence-dot offline"></span></div>
            <div class="message" data-author-id="u1"><span class="presence-dot offline"></span></div>
            <div class="message" data-author-id="u2"><span class="presence-dot offline"></span></div>
            <div class="message" data-author-id="u1"><span class="presence-dot offline"></span></div>
        </div>`;

    let lookups = 0;
    window.getAuthorPresence = () => { lookups += 1; return 'online'; };
    const realQueryAll = document.querySelectorAll.bind(document);
    let queryCalls = 0;
    document.querySelectorAll = (...args) => { queryCalls += 1; return realQueryAll(...args); };
    try {
        const changed = MessageUI.updatePresenceInDOM(null, new Set(['u1']));
        assert.equal(queryCalls, 1, 'one DOM query for the whole burst');
        assert.equal(lookups, 2, 'only the two matching rows are resolved');
        assert.equal(changed, 2, 'both dots moved to online');

        const dots = document.querySelectorAll('.presence-dot');
        assert.equal(dots[1].className, 'presence-dot online');
        assert.equal(dots[3].className, 'presence-dot online');
        assert.equal(dots[0].className, 'presence-dot offline', 'non-matching authors untouched');

        // The single-author form keeps its original behaviour.
        queryCalls = 0;
        assert.equal(MessageUI.updatePresenceInDOM('u0'), 1);
        assert.equal(queryCalls, 1, 'single-author refresh also does one query');
    } finally {
        document.querySelectorAll = realQueryAll;
        delete window.getAuthorPresence;
    }
});
