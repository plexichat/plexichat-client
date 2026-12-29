// Keyboard ownership inside the Stash file-manager listbox.
//
// bindFileManagerKeyboard() is bound to [data-stash-items], the same element
// that contains the filter bar (the launcher prepends it into the items host)
// and every card's action menu (createStashCardMenu mounts inside the card).
// The file-manager key model must therefore defer to nested controls: a text
// field owns typing/selection/navigation keys, and a control that already
// consumed the key (the menu calls preventDefault for arrows/Home/End/Enter)
// must not also drive card navigation, selection or open/delete requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.CustomEvent = window.CustomEvent;

const {
    bindFileManagerKeyboard,
    FILE_MANAGER_EVENTS,
} = await import('../../src/js/suite/apps/plexistash/file-manager-keys.js');
const { makeMenuKeyboardOperable } = await import('../../src/js/suite/launcher/keyboard-menu.js');

function key(el, value, mods = {}) {
    const event = new window.KeyboardEvent('keydown', {
        key: value, bubbles: true, cancelable: true, ...mods,
    });
    el.dispatchEvent(event);
    return event;
}

function makeCard(id) {
    const card = document.createElement('article');
    card.className = 'plexistash-file-card plexisuite-domain-card';
    card.dataset.itemId = id;
    card.tabIndex = -1;
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.dataset.stashSelect = '';
    box.dataset.itemId = id;
    box.setAttribute('aria-label', `Select ${id}`);
    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'plexistash-file-main';
    card.append(box, main);
    return card;
}

test('a text field nested in the listbox keeps its own keys', () => {
    const container = document.createElement('div');
    ['a', 'b', 'c'].forEach((id) => container.appendChild(makeCard(id)));
    const field = document.createElement('input');
    field.type = 'text';
    field.setAttribute('aria-label', 'Filter by owner');
    container.appendChild(field);
    document.body.appendChild(container);

    const binding = bindFileManagerKeyboard(container);
    const requests = [];
    container.addEventListener(FILE_MANAGER_EVENTS.delete, () => requests.push('delete'));
    container.addEventListener(FILE_MANAGER_EVENTS.open, () => requests.push('open'));
    field.focus();

    for (const value of [' ', 'Backspace', 'Delete', 'ArrowDown', 'Home', 'End']) {
        const event = key(field, value);
        assert.equal(event.defaultPrevented, false, `${value} must not be canceled in the field`);
        assert.equal(document.activeElement === field, true, `${value} must not move focus out of the field`);
    }
    const ctrlA = key(field, 'a', { ctrlKey: true });
    assert.equal(ctrlA.defaultPrevented, false, 'Ctrl+A must stay native in the field');
    assert.deepEqual(requests, [], 'no file-manager request may fire from the field');
    assert.equal(binding.model.size, 0, 'the field must not toggle a card selection');

    binding.destroy();
    container.remove();
});

test('the card action menu keeps arrows, Home/End and Enter after consuming them', () => {
    const container = document.createElement('div');
    const first = makeCard('a');
    const second = makeCard('b');
    const wrap = document.createElement('div');
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = 'More actions';
    const menu = document.createElement('div');
    menu.hidden = true;
    const picked = [];
    for (const label of ['Pin', 'Delete']) {
        const item = document.createElement('button');
        item.type = 'button';
        item.setAttribute('role', 'menuitem');
        item.textContent = label;
        item.addEventListener('click', () => picked.push(label));
        menu.appendChild(item);
    }
    wrap.append(trigger, menu);
    first.appendChild(wrap);
    container.append(first, second);
    document.body.appendChild(container);

    makeMenuKeyboardOperable({ menu, trigger });
    const binding = bindFileManagerKeyboard(container);
    const opened = [];
    container.addEventListener(FILE_MANAGER_EVENTS.open, (event) => opened.push(event.detail.id));

    trigger.focus();
    key(trigger, 'Enter'); // opens the menu and focuses its first item
    assert.equal(menu.hidden, false);
    assert.equal(document.activeElement === menu.querySelector('[role="menuitem"]'), true);
    assert.deepEqual(opened, [], 'opening the menu must not open a card');

    key(document.activeElement, 'ArrowDown');
    assert.equal(document.activeElement === menu.querySelectorAll('[role="menuitem"]')[1], true, 'ArrowDown stays in the menu');
    key(document.activeElement, 'Home');
    assert.equal(document.activeElement === menu.querySelectorAll('[role="menuitem"]')[0], true, 'Home stays in the menu');
    key(document.activeElement, 'End');
    assert.equal(document.activeElement === menu.querySelectorAll('[role="menuitem"]')[1], true, 'End stays in the menu');

    key(document.activeElement, 'Enter');
    assert.deepEqual(picked, ['Delete'], 'Enter activates the focused menu item');
    assert.deepEqual(opened, [], 'Enter in the menu must not open a card');
    assert.equal(binding.model.focusIndex, 0, 'card focus index is untouched by menu navigation');

    binding.destroy();
    container.remove();
});
