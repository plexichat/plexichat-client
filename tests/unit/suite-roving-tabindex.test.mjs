import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import {
    createRovingFocus,
    isNavigable,
    setRovingTabindex,
} from '../../src/js/suite/shared/roving-tabindex.js';

function makeItems() {
    const window = new Window();
    const items = ['one', 'two', 'three'].map((label) => {
        const button = window.document.createElement('button');
        button.textContent = label;
        window.document.body.appendChild(button);
        return button;
    });
    return { window, items };
}

test('setRovingTabindex gives exactly one item a tab stop and skips disabled', () => {
    const { items } = makeItems();
    items[1].disabled = true;
    const active = setRovingTabindex(items, 1);
    assert.equal(active, 0);
    assert.deepEqual(items.map((i) => i.getAttribute('tabindex')), ['0', '-1', '-1']);
    assert.equal(isNavigable(items[1]), false);
});

test('vertical roving focus moves with up/down, Home and End and wraps', () => {
    const { window, items } = makeItems();
    const roving = createRovingFocus(items, { orientation: 'vertical' });
    assert.equal(roving.getActiveIndex(), 0);

    roving.handleKeydown(new window.KeyboardEvent('keydown', { key: 'ArrowDown' }));
    assert.equal(roving.getActiveIndex(), 1);
    assert.ok(window.document.activeElement === items[1]);

    roving.handleKeydown(new window.KeyboardEvent('keydown', { key: 'End' }));
    assert.equal(roving.getActiveIndex(), 2);
    roving.handleKeydown(new window.KeyboardEvent('keydown', { key: 'ArrowDown' }));
    assert.equal(roving.getActiveIndex(), 0);

    roving.handleKeydown(new window.KeyboardEvent('keydown', { key: 'ArrowUp' }));
    assert.equal(roving.getActiveIndex(), 2);
    roving.handleKeydown(new window.KeyboardEvent('keydown', { key: 'Home' }));
    assert.equal(roving.getActiveIndex(), 0);
    assert.equal(items[0].getAttribute('tabindex'), '0');
    assert.equal(items[2].getAttribute('tabindex'), '-1');
});

test('horizontal roving focus uses left/right and skips hidden items', () => {
    const { window, items } = makeItems();
    items[1].classList.add('hidden');
    const activated = [];
    const roving = createRovingFocus(items, {
        orientation: 'horizontal',
        onActivate: (item, index) => activated.push(index),
    });
    roving.handleKeydown(new window.KeyboardEvent('keydown', { key: 'ArrowRight' }));
    assert.equal(roving.getActiveIndex(), 2);
    roving.handleKeydown(new window.KeyboardEvent('keydown', { key: 'Enter' }));
    assert.deepEqual(activated, [2]);
    assert.equal(roving.handleKeydown(new window.KeyboardEvent('keydown', { key: 'ArrowDown' })), false);
});
