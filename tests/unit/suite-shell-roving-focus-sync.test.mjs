/**
 * Regression coverage for the suite chrome's composite widgets.
 *
 * Assertions are deliberately scalar/attribute-level: one Tab stop per group,
 * the stop follows aria-current, and a disabled command never keeps the stop.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import { createRovingFocus } from '../../src/js/suite/shared/roving-tabindex.js';

function group(labels, { orientation = 'vertical' } = {}) {
    const window = new Window();
    const items = labels.map((label) => {
        const button = window.document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        window.document.body.appendChild(button);
        return button;
    });
    return { window, items, roving: createRovingFocus(items, { orientation }) };
}

function tabStops(items) {
    return items.reduce((count, item) => count + (item.getAttribute('tabindex') === '0' ? 1 : 0), 0);
}

test('rail: retargeting the Tab stop follows aria-current without moving focus', () => {
    const { window, items, roving } = group(['Chat', 'Sum', 'Stash']);
    const sentinel = window.document.createElement('input');
    window.document.body.appendChild(sentinel);
    sentinel.focus();

    assert.equal(tabStops(items), 1);
    assert.equal(items[0].getAttribute('tabindex'), '0');

    items[2].setAttribute('aria-current', 'page');
    assert.equal(roving.setActive(2), 2);

    assert.equal(items[2].getAttribute('tabindex'), '0');
    assert.equal(items[0].getAttribute('tabindex'), '-1');
    assert.equal(tabStops(items), 1);
    assert.ok(window.document.activeElement === sentinel, 'retarget must not steal focus');
});

test('rail: arrow keys still wrap inside the widget after retargeting', () => {
    const { window, items, roving } = group(['Chat', 'Sum', 'Stash']);
    roving.setActive(2);
    roving.handleKeydown(new window.KeyboardEvent('keydown', { key: 'ArrowDown' }));
    assert.equal(roving.getActiveIndex(), 0);
    assert.ok(window.document.activeElement === items[0]);
    roving.handleKeydown(new window.KeyboardEvent('keydown', { key: 'ArrowUp' }));
    assert.equal(roving.getActiveIndex(), 2);
    assert.equal(tabStops(items), 1);
});

test('ribbon: refresh moves the Tab stop off a disabled command', () => {
    const { items, roving } = group(['New', 'Browse'], { orientation: 'horizontal' });
    assert.equal(items[0].getAttribute('tabindex'), '0');

    items[0].disabled = true;
    assert.equal(roving.refresh(), 1);
    assert.equal(items[0].getAttribute('tabindex'), '-1');
    assert.equal(items[1].getAttribute('tabindex'), '0');
    assert.equal(tabStops(items), 1);

    items[0].disabled = false;
    assert.equal(roving.refresh(), 1, 'an enabled command does not steal the stop back');
    assert.equal(tabStops(items), 1);
});

test('ribbon: a row with no enabled command keeps no Tab stop', () => {
    const { items, roving } = group(['New', 'Browse'], { orientation: 'horizontal' });
    items[0].disabled = true;
    items[1].disabled = true;
    roving.refresh();
    assert.deepEqual(items.map((item) => item.getAttribute('tabindex')), ['-1', '-1']);
    assert.equal(tabStops(items), 0);
});
