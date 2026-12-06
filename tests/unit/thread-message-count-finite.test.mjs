// Usability regression: thread rows interpolate `message_count` into a
// template. The earlier fix coerced it to a non-negative number with `|| 0`,
// but `Number('Infinity')` is truthy, so a hostile or broken payload rendered
// "Infinity msgs", and a fractional count rendered "1.5 msgs". Counts are now
// clamped to a finite, non-negative integer before they reach the DOM.
//
// Scalar assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.requestAnimationFrame = (cb) => cb();
globalThis.showToast = () => {};
window.showToast = globalThis.showToast;

const { renderThreadsList } = await import('../../src/js/features/thread.js');

function metaFor(count) {
    const el = document.createElement('div');
    el.id = 'threads-list';
    document.body.appendChild(el);
    renderThreadsList([{ id: 't-count', name: 'Thread', message_count: count }]);
    const meta = el.querySelector('.thread-meta');
    const text = meta ? meta.textContent : '';
    el.remove();
    return text;
}

test('a non-finite or fractional count renders as a whole number of messages', () => {
    assert.match(metaFor('Infinity'), /0 msgs/, 'Infinity is not a message count');
    assert.match(metaFor(-Infinity), /0 msgs/, 'negative Infinity is not a message count');
    assert.match(metaFor(1.5), /1 msgs/, 'fractional counts are floored');
    assert.match(metaFor(-5), /0 msgs/, 'negative counts clamp to zero');
    assert.match(metaFor('12abc'), /0 msgs/, 'junk strings coerce to zero');
});

test('a legitimate integer count still renders unchanged', () => {
    assert.match(metaFor(12), /12 msgs/, 'a real count survives');
    assert.match(metaFor('7'), /7 msgs/, 'a numeric string is coerced');
});
