// Regression: `renderThreadsList()` (the threads pane used by channels and
// group DMs) interpolated `t.message_count` straight into an innerHTML
// template. `message_count` is server-controlled; a hostile thread row could
// set it to a string such as `<img src=x onerror=...>` and inject live markup.
// The fix coerces it to a bounded, non-negative integer before it reaches the
// sink. This test proves the payload really is markup (non-vacuous) and that
// the renderer no longer parses it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const PAYLOAD = '<img src=x onerror="window.__pwned=1">';

const { renderThreadsList } = await import('../../src/js/features/thread.js');

function mountList() {
    document.body.innerHTML = '<div id="threads-list" class="threads-list"></div>';
    return document.getElementById('threads-list');
}

test('the payload is genuinely executable markup (non-vacuous)', () => {
    const probe = document.createElement('div');
    probe.innerHTML = `x ${PAYLOAD} msgs`;
    assert.ok(probe.querySelector('img'), 'the payload parses into an <img> element');
});

test('message_count cannot inject markup into a thread row', () => {
    const list = mountList();
    renderThreadsList([{ id: 'thread-1', name: 'Thread', message_count: PAYLOAD }]);

    const meta = list.querySelector('.thread-meta');
    assert.ok(meta, 'the thread row rendered a meta span');

    assert.equal(list.querySelectorAll('img').length, 0, 'no <img> element was injected');
    assert.equal(list.querySelector('[onerror]'), null, 'no onerror attribute reached the DOM');
    assert.equal(window.__pwned, undefined, 'the injected handler never ran');

    assert.match(meta.textContent, /0 msgs/, 'a non-numeric count is coerced to a safe number');
    assert.doesNotMatch(meta.textContent, /<img/, 'the raw payload is not emitted as text');
});

test('a legitimate numeric message_count still renders', () => {
    const list = mountList();
    renderThreadsList([{ id: 'thread-2', name: 'Thread', message_count: 12 }]);

    const meta = list.querySelector('.thread-meta');
    assert.ok(meta, 'the thread row rendered a meta span');
    assert.match(meta.textContent, /12 msgs/, 'the real count survives');
});
