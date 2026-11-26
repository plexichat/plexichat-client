// Perf regression: the pinned-messages strip was rebuilt from scratch on every
// CHANNEL_PINS_UPDATE (including replayed frames of an unchanged pin set), and
// on every repeat click of the pinned button. The strip is a pure function of
// the rows' visible fields, so a duplicate refresh should mount nothing.
// This test counts row builds/appends as scalars only; it never deep-diffs
// happy-dom DOM objects (deep diffs OOM in this repo).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;
globalThis.AppState = { currentChannel: { id: 'chan-1' } };

await import('../../src/js/modules/messages/message-actions.js');
const MessageActions = window.MessageActions;

function freshPins(count = 3) {
    return Array.from({ length: count }, (_, i) => ({
        id: `pin-${i}`,
        author_username: `author-${i}`,
        content: `pinned body ${i}`,
        created_at: Date.now() + i,
    }));
}

function harness() {
    document.body.innerHTML = '';
    let builds = 0;
    const realCreate = MessageActions.createPinnedRow;
    MessageActions.createPinnedRow = function (msg) {
        builds += 1;
        return realCreate.call(this, msg);
    };
    MessageActions.showPinnedMessagesModal(freshPins());
    const list = document.getElementById('pinned-messages-list');
    builds = 0; // baseline is already mounted; count only subsequent appends
    return {
        list,
        get builds() { return builds; },
        render(model) { MessageActions.showPinnedMessagesModal(model); },
        restore() { MessageActions.createPinnedRow = realCreate; },
    };
}

test('an unchanged pin set does not rebuild the pinned strip', () => {
    const h = harness();
    try {
        assert.equal(h.list.querySelectorAll('.pinned-message').length, 3, 'baseline mounts one row per pin');
        // A replayed pins frame re-fetches the same visible rows.
        h.render(freshPins());
        assert.equal(h.builds, 0, 'identical pin set must not append any row');
        assert.equal(h.list.querySelectorAll('.pinned-message').length, 3, 'mounted row count is unchanged');
    } finally {
        h.restore();
    }
});

test('a real pin change rebuilds the strip exactly once', () => {
    const h = harness();
    try {
        const changed = freshPins();
        changed[1].content = 'edited pinned body';
        h.render(changed);
        assert.equal(h.builds, 3, 'a changed visible field rebuilds one row per pin');
        const shorter = freshPins(2);
        h.render(shorter);
        assert.equal(h.builds, 5, 'a shorter pin set rebuilds one row per remaining pin');
    } finally {
        h.restore();
    }
});

test('an externally cleared strip forces a rebuild', () => {
    const h = harness();
    try {
        h.list.innerHTML = '';
        h.render(freshPins());
        assert.equal(h.builds, 3, 'a cleared strip cannot reuse the memoized signature');
    } finally {
        h.restore();
    }
});
