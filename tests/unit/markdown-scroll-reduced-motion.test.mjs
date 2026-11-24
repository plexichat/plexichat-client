// Reduced-motion regression: scrollToMessage() is the shared jump target for
// pinned messages, search results, reply jumps and bookmarks. It used to call
// el.scrollIntoView({ behavior: "smooth" }) unconditionally. A @media
// (prefers-reduced-motion: reduce) CSS rule cannot override the JS scroll
// behavior option, so a reduced-motion user still got a long animated scroll.
// The helper must fall back to an instant ("auto") scroll for those users,
// while normal-motion users keep the smooth scroll.

import test from 'node:test';
import assert from 'node:assert/strict';

const scrolls = [];
let reduceMotion = false;

const el = {
    classList: { remove() {}, add() {} },
    get offsetWidth() { return 120; },
    scrollIntoView(options) { scrolls.push(options); },
    setAttribute() {},
    focus() {},
};

globalThis.window = {
    location: { origin: 'https://plexichat.example' },
    matchMedia(query) {
        assert.equal(query, '(prefers-reduced-motion: reduce)');
        return { matches: reduceMotion };
    },
};
globalThis.document = { querySelector() { return el; } };

const { scrollToMessage } = await import('../../src/js/ui/markdown.js');

function jump() {
    scrolls.length = 0;
    scrollToMessage('m-42');
    assert.equal(scrolls.length, 1, 'scrollToMessage must issue exactly one scroll');
    return scrolls[0];
}

test('normal-motion users still get the smooth scroll', () => {
    reduceMotion = false;
    const options = jump();
    assert.equal(options.behavior, 'smooth');
    assert.equal(options.block, 'center');
});

test('reduced-motion users get an instant scroll instead', () => {
    reduceMotion = true;
    const options = jump();
    assert.equal(options.behavior, 'auto');
    assert.equal(options.block, 'center');
});
