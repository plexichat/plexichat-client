// Poll totals/counts come from the server. A hostile string (e.g.
// `<img src=x onerror=...>`) used to flow unsanitized into the poll meta line
// and the per-option count span, becoming live markup in the rendered message.
// Counts must be coerced to finite non-negative numbers before interpolation.

import test from 'node:test';
import assert from 'node:assert/strict';

import { escapeHtml } from '../../src/js/ui/sanitize.js';

globalThis.window = { escapeHtml };
globalThis.formatTimestamp = () => '12:00';

const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');

const PAYLOAD = '<img src=x onerror="window.__pwned=1">';

test('poll totals and option counts are numeric, not injected markup', () => {
    const message = {
        id: '1',
        poll: {
            id: 'p1',
            question: 'Pick one',
            options: [
                { id: 'a', text: 'Alpha' },
                { id: 'b', text: 'Beta' },
            ],
            total_votes: PAYLOAD,
            is_ended: false,
        },
        poll_results: {
            total_votes: PAYLOAD,
            options: [
                { id: 'a', vote_count: PAYLOAD },
                { id: 'b', vote_count: 2 },
            ],
        },
    };

    const html = MessageParser.renderPoll(message);
    assert.ok(!html.includes('<img'), 'payload must not become an element');
    assert.ok(!html.includes('onerror'), 'no injected attribute may survive');
    assert.ok(html.includes('0 votes'), 'hostile total coerced to zero');
    assert.ok(html.includes('>0</span>'), 'hostile option count coerced to zero');
    assert.ok(html.includes('>2</span>'), 'legitimate option count still renders');
});
