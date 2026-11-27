// A11y regression: the per-option poll tally (.poll-option-count) rendered a
// bare numeral with no role, no accessible name and no live-region semantics,
// so assistive tech announced "Alpha 5" with no indication the number was a
// vote count. Each tally now exposes role="status" plus an aria-label derived
// from the very same coerced count used for the visible glyphs, so the name
// and the visible text can never drift apart (mirrors the plexiscript
// find-count counter fix).
// Scalar/attribute assertions only, no DOM deep-diff (see scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';

import { escapeHtml } from '../../src/js/ui/sanitize.js';

globalThis.window = { escapeHtml };
globalThis.formatTimestamp = () => '12:00';

const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');

function resultsMessage(counts, totalVotes) {
    return {
        id: 'm1',
        poll: {
            id: 'p1',
            question: 'Pick one',
            options: [
                { id: 'a', text: 'Alpha' },
                { id: 'b', text: 'Beta' },
            ],
            is_ended: false,
            total_votes: totalVotes,
        },
        poll_results: {
            total_votes: totalVotes,
            options: counts.map((vote_count, i) => ({ id: i === 0 ? 'a' : 'b', vote_count })),
        },
    };
}

test('each poll option tally has role=status and a vote-count accessible name', () => {
    const html = MessageParser.renderPoll(resultsMessage([3, 1], 4));

    const spans = html.match(/<span class="poll-option-count"[^>]*>[^<]*<\/span>/g) || [];
    assert.equal(spans.length, 2, 'one tally span per option');
    assert.equal(spans.every(s => s.includes('role="status"')), true,
        'tallies expose status live-region semantics');
    assert.equal(html.includes('aria-label="3 votes">3</span>'), true,
        'plural tally name matches its visible count');
    assert.equal(html.includes('aria-label="1 vote">1</span>'), true,
        'singular tally name matches its visible count');
});

test('poll tally accessible name stays numeric for hostile counts', () => {
    const html = MessageParser.renderPoll(resultsMessage(['<img src=x onerror=alert(1)>', 2], 2));
    assert.equal(html.includes('<img'), false, 'no injected element');
    assert.equal(html.includes('onerror'), false, 'no injected attribute');
    assert.equal(html.includes('aria-label="0 votes">0</span>'), true,
        'hostile count coerced to zero in both name and visible text');
});
