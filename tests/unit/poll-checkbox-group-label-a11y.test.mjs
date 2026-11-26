// Usability/a11y regression: for multiple-choice polls the `.poll-options`
// container held a set of checkboxes with no group semantics and no reference
// to the visible poll question. Screen-reader users were told each option's
// name but never what the set of choices was for. The container is now a
// labelled group pointing at the visible question text.
//
// Scalar/boolean assertions only, no DOM deep-diff (see scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';

import { escapeHtml } from '../../src/js/ui/sanitize.js';

globalThis.window = { escapeHtml };
globalThis.formatTimestamp = () => '12:00';

const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');

const message = {
    id: 'm1',
    poll: {
        id: 'p1',
        question: 'Pick your favorites',
        options: [
            { id: 'a', text: 'Alpha' },
            { id: 'b', text: 'Beta' },
        ],
        allow_multiple_choice: true,
        is_ended: false,
    },
    poll_results: null,
};

test('multiple-choice poll checkboxes are a labelled group', () => {
    const html = MessageParser.renderPoll(message);

    assert.equal((html.match(/type="checkbox"/g) || []).length, 2,
        'the poll renders one checkbox per option');
    assert.equal(html.includes('<div class="poll-question" id="poll-question-p1">'), true,
        'the visible question carries a referenceable id');
    assert.equal(html.includes('role="group"'), true,
        'the options container exposes group semantics');
    assert.equal(html.includes('aria-labelledby="poll-question-p1"'), true,
        'the group points at the visible question');
    assert.equal(html.includes('>Pick your favorites</div>'), true,
        'the referenced label text is visible in the markup');
});
