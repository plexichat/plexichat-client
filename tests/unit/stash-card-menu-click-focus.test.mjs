// Regression: createStashCardMenu() toggles a role="menu" popup directly in
// its trigger's click handler, leaving focus on the trigger. The keyboard
// helper's Escape / arrow listeners live on the menu, so a click-opened menu
// could not be dismissed or navigated from the keyboard. makeMenuKeyboardOperable
// now lands focus on the first menuitem whenever the menu is visible without
// focus inside it. Scalar/attribute assertions only -- no DOM deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;

const { makeMenuKeyboardOperable } = await import(
    '../../src/js/suite/launcher/keyboard-menu.js'
);

let cleanup = () => {};

function setupMenu() {
    document.body.innerHTML = '';
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.setAttribute('aria-expanded', 'false');
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    const items = [];
    for (const label of ['Preview', 'Details', 'Delete']) {
        const item = document.createElement('button');
        item.type = 'button';
        item.setAttribute('role', 'menuitem');
        item.textContent = label;
        menu.appendChild(item);
        items.push(item);
    }
    document.body.append(trigger, menu);
    // createStashCardMenu wires its click handler BEFORE the keyboard helper;
    // it toggles `hidden` directly and does not move focus into the menu.
    trigger.addEventListener('click', () => {
        const willOpen = menu.hidden;
        menu.hidden = !willOpen;
        trigger.setAttribute('aria-expanded', String(willOpen));
    });
    cleanup = makeMenuKeyboardOperable({ menu, trigger });
    trigger.focus();
    return { trigger, menu, items };
}

function press(key) {
    // Keys go to the focused element, exactly as in a browser.
    document.activeElement.dispatchEvent(
        new win.KeyboardEvent('keydown', { key, bubbles: true }),
    );
}

afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
});

test('a click-opened card menu moves focus to its first item', () => {
    const { trigger, menu, items } = setupMenu();
    trigger.click();
    assert.equal(menu.hidden, false, 'menu is open');
    assert.equal(trigger.getAttribute('aria-expanded'), 'true', 'trigger announces open');
    assert.equal(document.activeElement === items[0], true, 'focus lands inside the menu');
});

test('arrow keys navigate a click-opened menu', () => {
    const { trigger, items } = setupMenu();
    trigger.click();
    press('ArrowDown');
    assert.equal(document.activeElement === items[1], true, 'ArrowDown advances one item');
    press('End');
    assert.equal(document.activeElement === items[2], true, 'End reaches last item');
});

test('Escape dismisses a click-opened menu and restores trigger focus', () => {
    const { trigger, menu } = setupMenu();
    trigger.click();
    assert.equal(document.activeElement === trigger, false, 'focus is inside the menu');
    press('Escape');
    assert.equal(menu.hidden, true, 'menu closed');
    assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'trigger announces closed');
    assert.equal(document.activeElement === trigger, true, 'focus restored to trigger');
});

test('keyboard open path still focuses first item (no double toggle)', () => {
    const { trigger, menu, items } = setupMenu();
    press('Enter');
    assert.equal(menu.hidden, false, 'menu opened by keyboard');
    assert.equal(document.activeElement === items[0], true, 'focus inside menu');
});
