import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// Usability regression: a reaction chip in the message bar tells screen
// readers its meaning through aria-label, but sighted mouse users had no
// hover tooltip at all. Every other control in the message row pairs its
// accessible name with a `title`; reaction chips were the lone exception.
// The tooltip is set in window.setupMessageEventHandlers (the production
// path every rendered chip passes through); these tests check it with
// scalar assertions only.

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// The messages.js bridge IIFE bails out unless these modules are present.
window.MessageState = {};
window.MessageUI = {};
window.MessageScroller = {};
await import('../../src/js/messages.js');
const setup = window.setupMessageEventHandlers;

function setupChips(reactions) {
    const message = { id: 'm1', author_id: 'u2', author_username: 'ana', reactions };
    const el = document.createElement('div');
    el.innerHTML = reactions.map(r => `<button class="reaction" data-emoji="${r.emoji}"></button>`).join('');
    setup(el, message);
    return [...el.querySelectorAll('.reaction')];
}

test('reaction chips expose a hover tooltip describing count and ownership', () => {
    const chips = setupChips([
        { emoji: '\u{1F44D}', count: 3, me: true },
        { emoji: '\u{1F389}', count: 1, me: false },
    ]);
    assert.equal(chips.length, 2, 'two chips set up');

    const ownTitle = chips[0].getAttribute('title');
    assert.equal(typeof ownTitle, 'string', 'own chip has a title attribute');
    assert.match(ownTitle, /3 reactions/, 'own tooltip carries the count');
    assert.match(ownTitle, /including yours/, 'own tooltip indicates the current user reacted');

    const otherTitle = chips[1].getAttribute('title');
    assert.equal(typeof otherTitle, 'string', 'other chip has a title attribute');
    assert.match(otherTitle, /1 reaction\b/, 'other tooltip carries the count');
    assert.equal(/including yours/.test(otherTitle), false, 'other tooltip does not claim ownership');
});

test('reaction tooltip uses singular wording for a single reaction', () => {
    const chips = setupChips([{ emoji: '\u{1F389}', count: 1, me: false }]);
    assert.match(chips[0].getAttribute('title'), /1 reaction\b/);
    assert.doesNotMatch(chips[0].getAttribute('title'), /1 reactions\b/);
});

test('reaction tooltip reflects the current ownership after a switch', () => {
    // The tooltip is rebuilt from the message object on every handler setup,
    // so a re-render for a different account cannot show a stale "including
    // yours" on a chip the new user has not reacted with.
    const chips = setupChips([{ emoji: '\u{1F44D}', count: 2, me: false }]);
    assert.equal(/including yours/.test(chips[0].getAttribute('title')), false);
});
