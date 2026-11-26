import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const nav = await import('../../src/js/plexiscribe/comment-nav.js');

function comments() {
    return [
        { id: 'c1', block_id: 'b1', body: 'one', resolved: false },
        { id: 'c2', block_id: 'b1', body: 'two', resolved: true },
        { id: 'c3', block_id: 'b2', body: 'three', resolved: false },
    ];
}

function editor() {
    document.body.innerHTML = '';
    const el = document.createElement('div');
    el.innerHTML = '<p data-block-id="b1">Alpha</p><p data-block-id="b2">Beta</p>';
    document.body.appendChild(el);
    return el;
}

test('anchorIndex groups threads by block id and openCount counts unresolved', () => {
    assert.deepEqual(Object.keys(nav.anchorIndex(comments())), ['b1', 'b2']);
    assert.equal(nav.anchorIndex(comments())['b1'].length, 2);
    assert.equal(nav.openCount(comments()), 2);
    assert.equal(nav.openCount([]), 0);
});

test('visibleThreads filters resolved threads and returns newest first', () => {
    assert.deepEqual(nav.visibleThreads(comments(), 'all').map((c) => c.id), ['c3', 'c2', 'c1']);
    assert.deepEqual(nav.visibleThreads(comments(), 'open').map((c) => c.id), ['c3', 'c1']);
});

test('renderAnchors paints a counted marker on anchored blocks and clearAnchors removes it', () => {
    const el = editor();
    assert.equal(nav.renderAnchors(el, comments()), 2);
    const markers = el.querySelectorAll('mark.plexiscribe-comment-marker');
    assert.equal(markers.length, 2);
    assert.equal(markers[0].textContent, '2');
    assert.ok(markers[0].classList.contains('open'));
    const b1 = el.querySelector('[data-block-id="b1"]');
    assert.equal(b1.getAttribute('data-comment-ids'), 'c1,c2');
    assert.ok(b1.classList.contains('plexiscribe-has-comments'));
    assert.equal(nav.setActiveAnchor(el, 'c2'), true);
    assert.ok(b1.classList.contains('plexiscribe-anchor-active'));
    nav.clearAnchors(el);
    assert.equal(el.querySelectorAll('mark.plexiscribe-comment-marker').length, 0);
    assert.equal(b1.classList.contains('plexiscribe-has-comments'), false);
});

test('wireThreadKeyboardNav moves focus with arrows and dispatches action shortcuts', () => {
    document.body.innerHTML = '';
    const list = document.createElement('div');
    list.innerHTML = '<div data-comment-id="c1"></div><div data-comment-id="c2"></div>';
    document.body.appendChild(list);
    const focused = [];
    const actions = [];
    const cleanup = nav.wireThreadKeyboardNav(list, {
        onFocus: (id) => focused.push(id),
        onReply: (id) => actions.push('reply:' + id),
        onResolve: (id) => actions.push('resolve:' + id),
        onJump: (id) => actions.push('jump:' + id),
    });
    const rows = list.querySelectorAll('[data-comment-id]');
    assert.equal(rows[0].tabIndex, 0);
    assert.equal(rows[1].tabIndex, -1);
    rows[0].dispatchEvent(new window.KeyboardEvent('keydown', { key: 'j', bubbles: true }));
    assert.ok(document.activeElement === rows[1]);
    assert.equal(rows[1].tabIndex, 0);
    rows[1].dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    rows[1].dispatchEvent(new window.KeyboardEvent('keydown', { key: 's', bubbles: true }));
    rows[1].dispatchEvent(new window.KeyboardEvent('keydown', { key: 'g', bubbles: true }));
    assert.deepEqual(actions, ['reply:c2', 'resolve:c2', 'jump:c2']);
    assert.ok(focused.includes('c2'));
    cleanup();
    rows[1].dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    assert.ok(document.activeElement === rows[1], 'listener removed after cleanup');
});
