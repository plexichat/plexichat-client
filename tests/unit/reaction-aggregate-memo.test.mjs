// Regression tests for the bounded reaction-aggregation memo used by
// MessageUI.messageSignature on every repaint.
//
// Before the memo, messageSignature() rebuilt the reaction string for every
// row on every repaint. A single reaction event repaints the whole channel, so
// hundreds of identical maps/joins ran for one changed message. The aggregation
// now lives in reaction-aggregate.js behind a fixed-size LRU, invalidated by
// every in-place mutation site. These tests pin correctness, the cap, the
// invalidation contract and the render-path wiring.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

import {
    REACTION_AGGREGATE_MAX,
    aggregateReactionSignature,
    getReactionSignature,
    invalidateReactionAggregate,
    reactionAggregateCacheSize,
    clearReactionAggregateCache,
} from '../../src/js/modules/messages/reaction-aggregate.js';

test.beforeEach(() => clearReactionAggregateCache());

test('aggregateReactionSignature mirrors the original render derivation', () => {
    assert.equal(aggregateReactionSignature(undefined), '');
    assert.equal(aggregateReactionSignature([]), '');
    assert.equal(aggregateReactionSignature(null), '');
    assert.equal(
        aggregateReactionSignature([
            { emoji: '👍', count: 3, me: true },
            { emoji: '🎉', count: 12, me: false },
        ]),
        '👍:3:1,🎉:12:0',
        'emoji, numeric count and me flag are preserved in order',
    );
});

test('repeated reads of one message hit the memo', () => {
    const message = { id: 'm1', reactions: [{ emoji: '👍', count: 2, me: true }] };
    const first = getReactionSignature(message);
    assert.equal(first, '👍:2:1');
    assert.equal(getReactionSignature(message), first);
    assert.equal(reactionAggregateCacheSize(), 1, 'one row, one cached entry');

    // The cached value is reused even though the underlying object changed:
    // mutation sites are required to invalidate explicitly (next test).
    message.reactions[0].count = 5;
    assert.equal(getReactionSignature(message), first, 'no recompute without invalidation');
});

test('invalidation drops the stale entry so the next read recomputes', () => {
    const message = { id: 'm2', reactions: [{ emoji: '👍', count: 2, me: true }] };
    assert.equal(getReactionSignature(message), '👍:2:1');

    message.reactions[0].count = 5;
    invalidateReactionAggregate('m2');
    assert.equal(getReactionSignature(message), '👍:5:1');
    assert.equal(reactionAggregateCacheSize(), 1, 'the entry was replaced, not duplicated');
});

test('a replaced reactions array recomputes even without an explicit invalidation', () => {
    const message = { id: 'm3', reactions: [{ emoji: '👍', count: 1, me: false }] };
    assert.equal(getReactionSignature(message), '👍:1:0');
    message.reactions = [{ emoji: '🚀', count: 9, me: true }];
    assert.equal(getReactionSignature(message), '🚀:9:1', 'array identity guard caught the swap');
});

test('the memo is bounded and evicts oldest-first', () => {
    const extra = REACTION_AGGREGATE_MAX + 40;
    for (let i = 0; i < extra; i++) {
        getReactionSignature({ id: `bulk-${i}`, reactions: [{ emoji: '✅', count: i, me: false }] });
    }
    assert.equal(
        reactionAggregateCacheSize(),
        REACTION_AGGREGATE_MAX,
        `cache never exceeds its ${REACTION_AGGREGATE_MAX}-entry cap`,
    );
    const hot = { id: 'hot', reactions: [{ emoji: '🔥', count: 1, me: true }] };
    getReactionSignature(hot);
    assert.equal(getReactionSignature(hot), '🔥:1:1', 'hot entry survives eviction');
});

test('invalidating with no id clears the whole cache', () => {
    getReactionSignature({ id: 'a', reactions: [] });
    getReactionSignature({ id: 'b', reactions: [] });
    assert.equal(reactionAggregateCacheSize(), 2);
    invalidateReactionAggregate();
    assert.equal(reactionAggregateCacheSize(), 0);
});

// The pure module is only useful if the render path and every mutation site
// actually use it. Pin the wiring so a future edit cannot silently reintroduce
// the per-render aggregation or leave a stale chip on screen.
test('message-ui.js reads reaction signatures from the memo', () => {
    const ui = fs.readFileSync(new URL('../../src/js/modules/messages/message-ui.js', import.meta.url), 'utf8');
    assert.match(ui, /import\s*\{\s*getReactionSignature\s*\}\s*from\s*'\.\/reaction-aggregate\.js'/, 'imports the memo');
    assert.match(ui, /const reactions = getReactionSignature\(message\);/, 'messageSignature uses the memo');
    assert.doesNotMatch(ui, /\(message\.reactions \|\| \[\]\)\.map\(/, 'the inline per-render aggregation is gone');
});

test('every reaction mutation site invalidates before repainting', () => {
    const reactions = fs.readFileSync(new URL('../../src/js/modules/messages/message-reactions.js', import.meta.url), 'utf8');
    const state = fs.readFileSync(new URL('../../src/js/modules/messages/message-state.js', import.meta.url), 'utf8');
    assert.match(reactions, /import\s*\{\s*invalidateReactionAggregate\s*\}\s*from\s*'\.\/reaction-aggregate\.js'/);
    assert.match(state, /import\s*\{\s*invalidateReactionAggregate\s*\}\s*from\s*'\.\/reaction-aggregate\.js'/);
    // import + optimistic add + local remove + local restore.
    assert.equal((reactions.match(/invalidateReactionAggregate/g) || []).length >= 4, true);
    // import + optimistic toggle + rollback + four socket reaction handlers.
    assert.equal((state.match(/invalidateReactionAggregate/g) || []).length >= 7, true);
});

// End-to-end through the optimistic owner: a toggle must invalidate the memo
// so the very next signature read sees the new tally.
test('an optimistic reaction toggle refreshes the memoized signature', async () => {
    const window = new Window();
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.localStorage = window.localStorage;

    const CHANNEL = 'chan-memo';
    const message = { id: 'm-live', reactions: [{ emoji: '👍', count: 1, me: false }] };
    globalThis.AppState = {
        currentChannel: { id: CHANNEL },
        messages: { [CHANNEL]: [message] },
    };
    window.AppState = globalThis.AppState;
    globalThis.MessageUI = window.MessageUI = { renderMessages: () => {} };
    globalThis.PlexiAPI = window.PlexiAPI = { addReaction: async () => ({}) };

    await import('../../src/js/modules/messages/message-reactions.js');
    clearReactionAggregateCache();
    assert.equal(getReactionSignature(message), '👍:1:0');

    await window.MessageReactions.addReaction(message.id, '👍');
    assert.equal(message.reactions[0].count, 2);
    assert.equal(message.reactions[0].me, true);
    assert.equal(getReactionSignature(message), '👍:2:1', 'the repaint sees the optimistic tally');
});
