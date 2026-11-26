import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createRuler, marginFromDelta } = await import('../../src/js/plexiscribe/ruler.js');

function setup(pageSize = 'A4', orientation = 'portrait') {
    document.body.innerHTML = '';
    const ruler = document.createElement('div');
    ruler.id = 'plexiscribe-modal-ruler';
    ruler.className = 'plexiscribe-ruler';
    const container = document.createElement('div');
    container.className = 'plexiscribe-page-container plexiscribe-print-layout';
    const editor = document.createElement('div');
    editor.className = 'plexiscribe-editor';
    container.append(ruler, editor);
    document.body.appendChild(container);
    const state = { pageSize, orientation, margins: 20 };
    const calls = [];
    const api = createRuler({
        state,
        MODAL_ID: 'plexiscribe-modal',
        onMarginsChange: (mm) => { calls.push(mm); state.margins = mm; },
    });
    assert.equal(api.wire(), true);
    return { state, calls, api, ruler };
}

test('ruler renders ticks and two accessible margin handles', () => {
    const { ruler } = setup();
    assert.ok(ruler.querySelectorAll('.plexiscribe-ruler-tick').length >= 20);
    assert.ok(ruler.querySelector('.plexiscribe-ruler-label'));
    const handles = ruler.querySelectorAll('[role="slider"]');
    assert.equal(handles.length, 2);
    handles.forEach((h) => {
        assert.ok(h.getAttribute('aria-valuenow'));
        assert.match(h.getAttribute('aria-label'), /margin/i);
        assert.equal(h.tabIndex, 0);
    });
});

test('keyboard arrows adjust margins through the callback', () => {
    const { state, calls, ruler } = setup();
    const left = ruler.querySelector('.plexiscribe-margin-left');
    const key = (name) => left.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    key('ArrowRight');
    assert.equal(state.margins, 21);
    key('ArrowLeft');
    assert.equal(state.margins, 20);
    key('PageUp');
    assert.equal(state.margins, 25);
    key('Home');
    assert.equal(state.margins, 0);
    key('End');
    assert.equal(state.margins, 50);
    assert.equal(calls.length, 5);
    assert.equal(left.getAttribute('aria-valuenow'), '50');
});

test('refresh repositions handles when page size changes', () => {
    const { state, api, ruler } = setup();
    const left = ruler.querySelector('.plexiscribe-margin-left');
    assert.equal(left.style.left, (20 / 210 * 100) + '%');
    state.pageSize = 'Letter';
    api.refresh();
    assert.equal(left.style.left, (20 / 215.9 * 100) + '%');
});

test('marginFromDelta clamps and respects side direction', () => {
    assert.equal(marginFromDelta(10, 10, 20, 'left'), 21);
    assert.equal(marginFromDelta(10, 10, 20, 'right'), 19);
    assert.equal(marginFromDelta(-1000, 1, 20), 0);
    assert.equal(marginFromDelta(1000, 1, 20), 50);
});
