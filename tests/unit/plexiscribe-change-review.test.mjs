import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createAnnotations } = await import('../../src/js/plexiscribe/annotations.js');

function setup(records) {
    document.body.innerHTML = '';
    const editor = document.createElement('div');
    editor.className = 'plexiscribe-editor';
    editor.innerHTML = '<p data-block-id="b1">Hello <ins data-tc-author="Ann">brave</ins> <del data-tc-author="Bob">old</del> world</p>';
    document.body.appendChild(editor);
    const state = {
        comments: [],
        readOnly: false,
        editor: { element: editor },
        trackRecords: records,
        trackChanges: false,
        dirty: false,
    };
    const api = createAnnotations({
        MODAL_ID: 'plexiscribe-modal',
        state,
        $: (id) => document.getElementById(id),
        currentUserId: () => 'u1',
        currentUserName: () => 'Tester',
        persistSnapshot() {},
        formatTimestamp: (ts) => String(ts),
    });
    return { api, state, editor };
}

function records() {
    return [
        { type: 'insert', text: 'brave', author: 'Ann', ts: 1 },
        { type: 'delete', text: 'old', author: 'Bob', ts: 2 },
    ];
}

test('change review lists each tracked change with accept/reject actions', () => {
    const { api, state } = setup(records());
    const panel = api.openChangeReview();
    assert.ok(panel);
    assert.equal(panel.getAttribute('role'), 'complementary');
    const rows = panel.querySelectorAll('.plexiscribe-review-row');
    assert.equal(rows.length, 2);
    assert.ok(rows[0].querySelector('.plexiscribe-review-accept'));
    assert.ok(rows[0].querySelector('.plexiscribe-review-reject'));
    assert.match(rows[0].textContent, /brave/);
    assert.equal(state.trackRecords.length, 2);
});

test('accepting one change edits the document and removes its record', () => {
    const { api, state, editor } = setup(records());
    api.openChangeReview();
    document.querySelector('.plexiscribe-review-accept').click();
    assert.ok(editor.innerHTML.includes('brave'));
    assert.ok(!editor.innerHTML.includes('<ins data-tc-author="Ann">'));
    assert.equal(state.trackRecords.length, 1);
    assert.equal(document.querySelectorAll('.plexiscribe-review-row').length, 1);
});

test('rejecting one change removes it from the document', () => {
    const { api, state, editor } = setup(records());
    api.openChangeReview();
    document.querySelector('.plexiscribe-review-reject').click();
    assert.ok(!editor.innerHTML.includes('brave'));
    assert.ok(editor.innerHTML.includes('<del data-tc-author="Bob">'));
    assert.equal(state.trackRecords.length, 1);
});

test('review pane rebuilds records from markup when none are tracked', () => {
    const { api, state } = setup([]);
    const panel = api.openChangeReview();
    assert.equal(panel.querySelectorAll('.plexiscribe-review-row').length, 2);
    assert.equal(state.trackRecords.length, 2);
});

test('closing review removes the pane', () => {
    const { api } = setup(records());
    api.openChangeReview();
    api.closeChangeReview();
    assert.equal(document.getElementById('plexiscribe-change-review-panel'), null);
});
