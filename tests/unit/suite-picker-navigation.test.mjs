import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import {
    createPickerNavigation,
    focusablePickerItems,
} from '../../src/js/suite/shared/picker-navigation.js';

function makePicker() {
    const window = new Window();
    const picker = window.document.createElement('div');
    picker.id = 'suite-app-picker';
    picker.innerHTML = `
        <div class="head"><strong>PlexiSuite</strong></div>
        <div class="grid">
          <button type="button" class="app">Sum</button>
          <button type="button" class="app" hidden>Hidden</button>
          <button type="button" class="app" disabled>Disabled</button>
          <button type="button" class="app">Scribe</button>
          <a href="/settings">Settings</a>
        </div>`;
    window.document.body.appendChild(picker);
    return { window, picker };
}

function key(window, name) {
    return new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
}

test('focusablePickerItems returns only visible, enabled controls in DOM order', () => {
    const { picker } = makePicker();
    const items = focusablePickerItems(picker);
    assert.deepEqual(items.map((item) => item.textContent.trim()), ['Sum', 'Scribe', 'Settings']);
});

test('picker navigation moves with arrows, wraps and supports Home/End', () => {
    const { window, picker } = makePicker();
    const nav = createPickerNavigation(picker);
    assert.equal(nav.getItems().length, 3);

    nav.focusFirst();
    assert.equal(window.document.activeElement, nav.getItems()[0]);
    assert.equal(nav.handleKeydown(key(window, 'ArrowDown')), true);
    assert.equal(window.document.activeElement, nav.getItems()[1]);
    nav.handleKeydown(key(window, 'ArrowDown'));
    assert.equal(window.document.activeElement, nav.getItems()[2], 'wraps to footer');
    nav.handleKeydown(key(window, 'ArrowDown'));
    assert.equal(window.document.activeElement, nav.getItems()[0]);

    nav.handleKeydown(key(window, 'End'));
    assert.equal(window.document.activeElement, nav.getItems()[2]);
    nav.handleKeydown(key(window, 'Home'));
    assert.equal(window.document.activeElement, nav.getItems()[0]);
    nav.handleKeydown(key(window, 'ArrowUp'));
    assert.equal(window.document.activeElement, nav.getItems()[2]);
});

test('picker navigation leaves Tab native and refreshes after content changes', () => {
    const { window, picker } = makePicker();
    const nav = createPickerNavigation(picker);
    assert.equal(nav.handleKeydown(key(window, 'Tab')), false);
    assert.equal(nav.handleKeydown(key(window, 'ArrowRight')), false);

    const extra = window.document.createElement('button');
    extra.type = 'button';
    extra.textContent = 'Board';
    picker.querySelector('.grid').appendChild(extra);
    assert.equal(nav.refresh(), true);
    assert.equal(nav.getItems().length, 4);
    nav.focusFirst();
    nav.handleKeydown(key(window, 'End'));
    assert.equal(window.document.activeElement, extra);
});

test('createPickerNavigation tolerates a missing picker', () => {
    const nav = createPickerNavigation(null);
    assert.equal(nav.handleKeydown({ key: 'ArrowDown' }), false);
    assert.equal(nav.focusFirst(), false);
    assert.deepEqual(nav.getItems(), []);
});
