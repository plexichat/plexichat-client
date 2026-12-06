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
    const status = document.createElement('div');
    status.id = 'plexiscribe-modal-status';
    host.appendChild(status);
    document.body.appendChild(host);
    const state = { editor: { element: editor } };
    const spy = { counts: 0 };
    const api = createFindReplace({
        MODAL_ID: 'plexiscribe-modal',
        state,
        $: (id) => document.getElementById(id),
        updateWordCount() { spy.counts++; },
        updateStatusBar() {},
    });
    api.openFindReplace(true);
    return { api, editor, state, spy };
}

test('find bar opens with labelled controls and a live counter', () => {
    const { api } = setup('<p>Alpha alpha</p>');
    const bar = document.getElementById('plexiscribe-modal-findbar');
    assert.ok(bar, 'find bar rendered');
    assert.ok(bar.querySelector('[aria-label="Find"]'));
    assert.ok(bar.querySelector('[aria-label="Next match"]'));
    assert.equal(bar.querySelector('#plexiscribe-modal-find-count').textContent, '0 / 0');
    api.closeFindReplace();
});

test('highlightMatches marks every match and reports the count', () => {
    const { api, editor } = setup('<p>Alpha alpha ALPHA</p>');
    assert.equal(api.highlightMatches('alpha'), 3);
    const marks = editor.querySelectorAll('mark.plexiscribe-find-highlight');
    assert.equal(marks.length, 3);
    assert.equal(marks[0].classList.contains('active'), true);
    assert.equal(editor.textContent, 'Alpha alpha ALPHA');
    assert.equal(document.getElementById('plexiscribe-modal-find-count').textContent, '1 / 3');
});

test('next/prev move the active match and update the counter', () => {
    const { api } = setup('<p>one one one</p>');
    api.highlightMatches('one');
    api.findNext('one', 1);
    assert.equal(document.getElementById('plexiscribe-modal-find-count').textContent, '2 / 3');
    api.findNext('one', -1);
    assert.equal(document.getElementById('plexiscribe-modal-find-count').textContent, '1 / 3');
    api.findNext('one', -1);
    assert.equal(document.getElementById('plexiscribe-modal-find-count').textContent, '3 / 3');
});

test('match-case and whole-word options narrow the result set', () => {
    const { api } = setup('<p>cat Cat scatter cat</p>');
    assert.equal(api.highlightMatches('cat'), 4);
    api.setOption('wholeWord', true);
    assert.equal(api.highlightMatches('cat'), 3);
    api.setOption('matchCase', true);
    assert.equal(api.highlightMatches('cat'), 2);
    assert.deepEqual(api.getOptions(), { matchCase: true, wholeWord: true });
});

test('replaceAll swaps text safely and clears highlights', () => {
    const { api, editor, spy } = setup('<p>red <b>red</b> red</p>');
    assert.equal(api.highlightMatches('red'), 3);
    assert.equal(api.replaceAll('red', 'blue'), 3);
    assert.equal(editor.textContent, 'blue blue blue');
    assert.equal(editor.querySelectorAll('mark').length, 0);
    assert.ok(spy.counts >= 1, 'word count refreshed after replace');
});

test('replaceNext changes only the active match', () => {
    const { api, editor } = setup('<p>x x x</p>');
    api.highlightMatches('x');
    assert.equal(api.replaceNext('x', 'y'), true);
    assert.equal(editor.textContent, 'y x x');
});

test('clearHighlights restores the original markup', () => {
    const { api, editor } = setup('<p>keep <em>keep</em></p>');
    api.highlightMatches('keep');
    api.clearHighlights();
    assert.equal(editor.querySelectorAll('mark').length, 0);
    assert.ok(editor.querySelector('em'));
});
