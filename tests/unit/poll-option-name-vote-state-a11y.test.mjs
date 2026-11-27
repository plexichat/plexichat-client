// A11y regression: poll vote option controls (single-choice radio-style
// buttons and multi-choice checkboxes) must expose an accessible name that
// says WHICH option they represent and WHETHER the viewer voted for it.
// A name from content alone names the option but leaves unselected options
// without any vote state. Scalar/attribute assertions on rendered HTML
// strings only -- no happy-dom DOM deep-diff.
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
const tags = (html, re) => html.match(re) || [];
function attr(tag, name) {
    const m = tag.match(new RegExp('\\b' + name + '="([^"]*)"'));
    return m ? m[1] : null;
}

test('single-choice option buttons name the option and its vote state', () => {
    const html = MessageParser.renderPoll(makeMessage());
    const buttons = tags(html, /<button[^>]*class="poll-option-button[^"]*"[^>]*>/g);
    assert.equal(buttons.length, 2, 'one interactive button per option');
    for (const btn of buttons) {
        const label = attr(btn, 'aria-label');
        assert.ok(label, 'each option button exposes an aria-label');
        assert.match(label, /Alpha|Beta/, 'the label names the option');
        assert.match(label, /not voted/, 'an unvoted option announces its vote state');
    }
    assert.equal(count(html, /\baria-label=/g), 2, 'no stray labels in vote mode');
});

test('a voted single-choice option reports voted, the other not voted', () => {
    const html = MessageParser.renderPoll(makeMessage({
        poll_results: {
            total_votes: 1,
            user_voted: true,
            user_votes: ['b'],
            options: [{ id: 'a', vote_count: 0 }, { id: 'b', vote_count: 1 }],
        },
        _forceVoteMode: true,
    }));
    const buttons = tags(html, /<button[^>]*class="poll-option-button[^"]*"[^>]*>/g);
    const a = buttons.find((b) => b.includes('data-option-id="a"'));
    const b = buttons.find((b) => b.includes('data-option-id="b"'));
    assert.equal(attr(a, 'aria-label'), 'Alpha, not voted', 'unselected option label');
    assert.equal(attr(b, 'aria-label'), 'Beta, voted', 'selected option label');
    assert.match(b, /aria-checked="true"/, 'aria-checked state is preserved');
});

test('multi-choice option checkboxes name the option and its vote state', () => {
    const message = makeMessage();
    message.poll.allow_multiple_choice = true;
    const html = MessageParser.renderPoll(message);
    const boxes = tags(html, /<input[^>]*class="poll-option-checkbox"[^>]*>/g);
    assert.equal(boxes.length, 2, 'one checkbox per option');
    for (const box of boxes) {
        const label = attr(box, 'aria-label');
        assert.ok(label, 'each checkbox exposes an aria-label');
        assert.match(label, /Alpha|Beta/, 'the label names the option');
        assert.match(label, /not voted/, 'an unvoted option announces its vote state');
    }
    assert.equal(count(html, /aria-checked=/g), 0, 'native checkbox state is not duplicated');
});

test('a voted multi-choice option reports voted, the other not voted', () => {
    const message = makeMessage({
        poll_results: {
            total_votes: 1,
            user_voted: true,
            user_votes: ['a'],
            options: [{ id: 'a', vote_count: 1 }, { id: 'b', vote_count: 0 }],
        },
        _forceVoteMode: true,
    });
    message.poll.allow_multiple_choice = true;
    const html = MessageParser.renderPoll(message);
    const boxes = tags(html, /<input[^>]*class="poll-option-checkbox"[^>]*>/g);
    const a = boxes.find((b) => b.includes('data-option-id="a"'));
    const b = boxes.find((b) => b.includes('data-option-id="b"'));
    assert.equal(attr(a, 'aria-label'), 'Alpha, voted', 'checked option label');
    assert.equal(attr(b, 'aria-label'), 'Beta, not voted', 'unchecked option label');
    assert.match(a, /\bchecked\b/, 'native checked state is preserved');
});

test('option text cannot break out of the aria-label attribute', () => {
    const message = makeMessage();
    message.poll.options = [{ id: 'a', text: 'Say "hi" & bye' }];
    const html = MessageParser.renderPoll(message);
    const btn = tags(html, /<button[^>]*class="poll-option-button[^"]*"[^>]*>/g)[0];
    const label = attr(btn, 'aria-label');
    assert.ok(label, 'aria-label is present');
    assert.match(label, /&quot;hi&quot;/, 'quote is escaped inside the value');
    assert.match(label, /&amp;/, 'ampersand is escaped inside the value');
    assert.equal(count(html, /onerror=/gi), 0, 'no injected handler');
});

test('the sanitizer keeps the new aria-label and existing radio semantics', () => {
    clearSanitizeMemo();
    const html = MessageParser.renderPoll(makeMessage());
    assert.equal(count(html, /aria-label="[^"]*, not voted"/g), 2, 'aria-label survives the allowlist scrub');
    assert.equal(count(html, /role="radio"/g), 2, 'radio roles survive');
    assert.equal(count(html, /aria-checked="false"/g), 2, 'aria-checked survives');
    assert.equal(html.includes('>Alpha</button>'), true, 'visible option text is unchanged');
});
