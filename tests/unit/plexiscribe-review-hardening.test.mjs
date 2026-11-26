import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createAnnotations } = await import('../../src/js/plexiscribe/annotations.js');

function setup() {
    document.body.innerHTML = '';
    const editor = document.createElement('div');
    editor.innerHTML = '<p data-block-id="b1">Hello <ins data-tc-author="Ann">new</ins> <del data-tc-author="Bob">old</del></p>';
    document.body.appendChild(editor);
    const state = {
        comments: [], readOnly: false, editor: { element: editor },
        trackRecords: [], trackChanges: false, dirty: false,
    };
    const api = createAnnotations({
        MODAL_ID: 'plexiscribe-modal', state,
        $: (id) => document.getElementById(id),
        currentUserId: () => 'u1', currentUserName: () => 'Tester',
        persistSnapshot() {}, formatTimestamp: (ts) => String(ts),
    });
    return { api, state, editor };
}

test('the ribbon exposes exactly one Review Changes button', async () => {
    const src = await readFile(new URL('../../src/js/plexiscribe/toolbar/tabs.js', import.meta.url), 'utf8');
    const count = src.split('action: "review-changes"').length - 1;
    assert.equal(count, 1, `expected one review button, found ${count}`);
});

test('the review pane header shows an insertions/deletions summary counter', () => {
    const { api, state } = setup();
    const panel = api.openChangeReview();
    assert.equal(state.trackRecords.length, 2);
    assert.match(panel.querySelector('.plexiscribe-review-head h3').textContent, /\(\s*2\s*\).*\+1 added.*−1 removed/);
    assert.equal(panel.querySelectorAll('.plexiscribe-review-row').length, 2);
});

test('accepting a change updates the summary counter', () => {
    const { api } = setup();
    api.openChangeReview();
    document.querySelector('.plexiscribe-review-accept').click();
    const title = document.querySelector('.plexiscribe-review-head h3').textContent;
    assert.match(title, /\(\s*1\s*\)/);
    assert.match(title, /\+0 added/);
});
