// Usability: the threads pane's empty states were one terse line. The active
// list said "Create one!" without naming the control; the archived list said
// only "No archived threads", which reads identically to an empty channel and
// never explains that archived threads are filtered out of the active list.
// Each state now explains what is empty and where the matching action lives.
// Scalar/boolean assertions only -- no DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { renderThreadsList } = await import('../../src/js/features/thread.js');

function mountList() {
    document.body.innerHTML = '<div id="threads-list" class="threads-list" role="region" aria-live="polite"></div>';
    return document.getElementById('threads-list');
}

test('the active empty list names the New thread control', () => {
    const list = mountList();
    renderThreadsList([]);
    assert.match(list.textContent, /No threads yet/);
    assert.match(list.textContent, /New thread button/,
        'the create path is named, not just "Create one!"');
});

test('the archived empty list explains the filter and the archive path', () => {
    const list = mountList();
    renderThreadsList([], true);
    assert.match(list.textContent, /No archived threads/);
    assert.match(list.textContent, /hidden from the active list/,
        'the user learns why the list looks empty');
    assert.match(list.textContent, /Archive a thread from its drawer/,
        'the archive action is named');
});

test('a populated list renders no empty-state copy (non-vacuity)', () => {
    const list = mountList();
    renderThreadsList([{ id: 'thread-1', name: 'Thread', message_count: 1 }]);
    assert.equal(list.querySelector('.empty-state'), null);
    assert.doesNotMatch(list.textContent, /No threads yet|No archived threads/);
});
