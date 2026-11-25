// A11y regression: single-choice poll options used to be plain buttons in a
// role="group", with the chosen option announced only by the "You voted"
// badge text. They now form a labelled radiogroup whose options expose
// role="radio" + aria-checked (one tab stop for arrow-key navigation).
// Multi-choice polls keep their native checkbox group.
// Scalar/attribute assertions only, no DOM deep-diff (see scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import { clearSanitizeMemo } from '../../src/js/modules/messages/message-sanitize.js';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.formatTimestamp = () => '12:00';

const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');

function makeMessage(overrides = {}) {
    return {
        id: 'm1',
        poll: {
            id: 'p1',
            question: 'Pick one',
            options: [{ id: 'a', text: 'Alpha' }, { id: 'b', text: 'Beta' }],
            allow_multiple_choice: false,
            is_ended: false,
        },
        poll_results: null,
        ...overrides,
    };
}

const count = (html, re) => (html.match(re) || []).length;

test('single-choice options are a labelled radiogroup with radio semantics', () => {
    const html = MessageParser.renderPoll(makeMessage());
    assert.equal(html.includes('role="radiogroup"'), true, 'single-choice container is a radiogroup');
    assert.equal(html.includes('role="group"'), false, 'no generic group role remains on single-choice');
    assert.equal(html.includes('aria-labelledby="poll-question-p1"'), true, 'radiogroup references the visible question');
    assert.equal(count(html, /role="radio"/g), 2, 'one radio role per option');
    assert.equal(count(html, /aria-checked="false"/g), 2, 'unvoted options report checked=false');
    assert.equal(count(html, /tabindex="0"/g), 1, 'exactly one option is in the tab order');
    assert.equal(count(html, /tabindex="-1"/g), 1, 'the other option is reached with arrow keys');
    assert.equal(html.includes('>Alpha</button>'), true, 'option text is unchanged');
});

test('the previously selected option exposes checked=true and the voted badge', () => {
    const html = MessageParser.renderPoll(makeMessage({
        poll_results: {
            total_votes: 1,
            user_voted: true,
            user_votes: ['b'],
            options: [{ id: 'a', vote_count: 0 }, { id: 'b', vote_count: 1 }],
        },
        _forceVoteMode: true,
    }));
    assert.equal(count(html, /aria-checked="true"/g), 1, 'exactly one option is checked');
    assert.equal(count(html, /aria-checked="false"/g), 1, 'the other option is unchecked');
    assert.equal(count(html, /You voted/g), 1, 'the You voted badge is preserved');
    const bTag = html.split('<button').find(part => part.includes('data-option-id="b"')) || '';
    assert.equal(bTag.includes('aria-checked="true"'), true, 'the voted option is the checked radio');
    assert.equal(html.includes('disabled'), false, 'change-vote mode keeps options enabled');
});

test('disabled-after-vote options keep radio state and the view-results action', () => {
    const html = MessageParser.renderPoll(makeMessage({
        poll_results: {
            total_votes: 1,
            user_voted: true,
            user_votes: ['a'],
            options: [{ id: 'a', vote_count: null }, { id: 'b', vote_count: null }],
        },
    }));
    assert.equal(count(html, /<button[^>]*disabled/g), 2, 'both options are disabled after voting');
    assert.equal(count(html, /aria-checked="true"/g), 1, 'the chosen option stays checked');
    assert.equal(html.includes('poll-results-btn'), true, 'view-results action is unchanged');
    assert.equal(html.includes('You voted'), true, 'voted badge is unchanged');
});

test('results view keeps count text and is not given radio semantics', () => {
    const html = MessageParser.renderPoll(makeMessage({
        poll_results: {
            total_votes: 2,
            user_voted: true,
            user_votes: ['a'],
            options: [{ id: 'a', vote_count: 1 }, { id: 'b', vote_count: 1 }],
        },
    }));
    assert.equal(html.includes('role="radiogroup"'), true, 'the labelled container role is stable');
    assert.equal(count(html, /role="radio"/g), 0, 'result rows are not interactive radios');
    assert.equal(count(html, /class="poll-option-count"/g), 2, 'per-option count spans remain');
    assert.equal(html.includes('>1</span>'), true, 'count text is still rendered');
});

test('multiple-choice polls remain a labelled checkbox group', () => {
    const message = makeMessage();
    message.poll.allow_multiple_choice = true;
    const html = MessageParser.renderPoll(message);
    assert.equal(html.includes('role="group"'), true, 'checkbox container keeps group semantics');
    assert.equal(html.includes('role="radiogroup"'), false, 'no radiogroup on multi-choice');
    assert.equal(count(html, /type="checkbox"/g), 2, 'native checkboxes unchanged');
    assert.equal(count(html, /aria-checked=/g), 0, 'no duplicate checked state on checkboxes');
});

test('the DOM sanitizer keeps role and aria-checked on single-choice options', () => {
    clearSanitizeMemo();
    const html = MessageParser.renderPoll(makeMessage());
    assert.equal(count(html, /aria-checked="false"/g), 2, 'aria-checked survives the allowlist scrub');
    assert.equal(count(html, /role="radio"/g), 2, 'role survives the allowlist scrub');
});
