import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { enablePickerNavigation, focusFirstItem } = await import(
    '../../src/js/plexiscribe/picker-navigation.js'
);

function keydown(key) {
    const target = document.activeElement || document.body;
    target.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

function makeGrid(count = 6) {
    document.body.innerHTML = '';
    const grid = document.createElement('div');
    for (let i = 0; i < count; i++) {
        const btn = document.createElement('button');
        btn.textContent = String.fromCharCode(97 + i);
        grid.appendChild(btn);
    }
    document.body.appendChild(grid);
    return grid;
}

test('roving tabindex moves with arrow keys in a grid', () => {
    const grid = makeGrid();
    enablePickerNavigation(grid, { selector: 'button', columns: 3 });
    const buttons = grid.querySelectorAll('button');
    assert.equal(buttons[0].tabIndex, 0);
    assert.equal(buttons[1].tabIndex, -1);
    assert.equal(document.activeElement, buttons[0]);

    keydown('ArrowRight');
    assert.equal(document.activeElement, buttons[1]);
    keydown('ArrowDown');
    assert.equal(document.activeElement, buttons[4]);
    keydown('ArrowUp');
    assert.equal(document.activeElement, buttons[1]);
    keydown('End');
    assert.equal(document.activeElement, buttons[5]);
    keydown('Home');
    assert.equal(document.activeElement, buttons[0]);
    keydown('ArrowLeft');
    assert.equal(document.activeElement, buttons[5]);
});

test('linear pickers move one item per up/down key', () => {
    const grid = makeGrid(4);
    enablePickerNavigation(grid, { selector: 'button', columns: 1 });
    const buttons = grid.querySelectorAll('button');
    keydown('ArrowDown');
    assert.equal(document.activeElement, buttons[1]);
    keydown('ArrowUp');
    assert.equal(document.activeElement, buttons[0]);
    keydown('ArrowUp');
    assert.equal(document.activeElement, buttons[3]);
});

test('items keep accessible names and focusFirstItem targets the grid', () => {
    const grid = makeGrid(3);
    const items = grid.querySelectorAll('button');
    items[1].setAttribute('aria-label', 'Second');
    enablePickerNavigation(grid, { selector: 'button' });
    assert.equal(items[0].getAttribute('aria-label'), 'a');
    assert.equal(items[1].getAttribute('aria-label'), 'Second');
    items[2].focus();
    assert.equal(focusFirstItem(grid, 'button'), items[0]);
});

test('picker popovers wire the navigation helper into all three pickers', async () => {
    const { readFile } = await import('node:fs/promises');
    const source = await readFile(new URL('../../src/js/plexiscribe/toolbar/popovers.js', import.meta.url), 'utf8');
    assert.match(source, /enablePickerNavigation\(container, \{ selector: '\.plexiscribe-symbol-btn', columns: 8 \}\)/);
    assert.match(source, /enablePickerNavigation\(container, \{ selector: '\.plexiscribe-symbol-btn', columns: 6 \}\)/);
    assert.match(source, /enablePickerNavigation\(list, \{ selector: '\.plexiscribe-thesaurus-item', columns: 1 \}\)/);
    assert.match(source, /focusFirstItem\(container, '\.plexiscribe-symbol-btn'\)/);
    assert.match(source, /"Insert " \+ symbol/);
});
