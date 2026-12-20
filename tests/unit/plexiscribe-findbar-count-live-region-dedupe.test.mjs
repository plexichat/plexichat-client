/**
 * A11y regression: the find bar's "X / Y" match counter is a polite live
 * region retained for the whole session (the find bar element survives
 * close/reopen). updateCount() rewrote its text unconditionally on every
 * highlight/next/prev -- highlightMatches even calls it twice per pass via
 * setActive -- so an unchanged count replaced the region's text node and was
 * re-announced (WCAG 4.1.3). The counter also lacked role=status and
 * aria-atomic. Assertions are scalar/attribute/identity only -- never DOM
 * deep-diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.NodeFilter = window.NodeFilter;

const { createFindReplace } = await import('../../src/js/plexiscribe/findreplace.js');

function setup(html) {
    document.body.innerHTML = '';
    const host = document.createElement('div');
    const wrap = document.createElement('div');
    wrap.id = 'plexiscribe-modal-editor-wrap';
    const editor = document.createElement('div');
    editor.className = 'plexiscribe-editor';
    editor.innerHTML = html;
    wrap.appendChild(editor);
    host.appendChild(wrap);
    document.body.appendChild(host);
    const api = createFindReplace({
        MODAL_ID: 'plexiscribe-modal',
        state: { editor: { element: editor } },
        $: (id) => document.getElementById(id),
        updateWordCount() {},
        updateStatusBar() {},
    });
    api.openFindReplace(false);
    return { api, editor };
}

function counter() {
    return document.getElementById('plexiscribe-modal-find-count');
}

test('find-bar counter is an atomic polite status region', () => {
    setup('<p>alpha</p>');
    const el = counter();
    assert.ok(el, 'find-bar counter exists');
    assert.equal(el.getAttribute('role'), 'status');
    assert.equal(el.getAttribute('aria-live'), 'polite');
    assert.equal(el.getAttribute('aria-atomic'), 'true', 'whole count line is read atomically');
});

test('an identical match count is never re-written', () => {
    const { api } = setup('<p>alpha alpha beta</p>');
    api.highlightMatches('alpha');
    assert.equal(counter().textContent, '1 / 2');
    assert.equal(counter().getAttribute('aria-label'), '2 matches');
    const firstTextNode = counter().firstChild;
    assert.equal(firstTextNode !== null, true, 'counter painted a text node');

    // Same query, same matches: updateCount runs again (twice inside
    // highlightMatches) but must leave the announced node untouched.
    // Compare booleans, never the nodes: a failing node assert would inspect
    // circular happy-dom objects and OOM the worker.
    api.highlightMatches('alpha');
    assert.equal(counter().textContent, '1 / 2');
    assert.equal(counter().firstChild === firstTextNode, true,
        'identical count keeps the same text node');
});

test('a real count change still repaints and announces', () => {
    const { api } = setup('<p>alpha alpha beta</p>');
    api.highlightMatches('alpha');
    const firstTextNode = counter().firstChild;

    api.findNext('alpha', 1);
    assert.equal(counter().textContent, '2 / 2');
    assert.equal(counter().firstChild !== firstTextNode, true,
        'changed count replaces the text node');

    api.highlightMatches('beta');
    assert.equal(counter().textContent, '1 / 1');
    assert.equal(counter().getAttribute('aria-label'), '1 matches');
});
