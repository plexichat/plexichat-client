import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.CustomEvent = window.CustomEvent;
globalThis.fetch = async () => { throw new Error('offline'); };

const {
    createSelectionModel,
    resolveFileManagerKey,
    bindFileManagerKeyboard,
    FILE_MANAGER_EVENTS,
} = await import('../../src/js/suite/apps/plexistash/file-manager-keys.js');

function key(el, value, mods = {}) {
    el.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: value, bubbles: true, cancelable: true, ...mods,
    }));
}

function makeCards(ids) {
    const container = document.createElement('div');
    for (const id of ids) {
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
        container.appendChild(card);
    }
    document.body.appendChild(container);
    return container;
}

test('createSelectionModel selects, toggles, selects all and clears', () => {
    const m = createSelectionModel(['a', 'b', 'c']);
    m.select('a').select('b');
    assert.equal(m.size, 2);
    assert.deepEqual(m.selectedIds(), ['a', 'b']);
    m.toggle('b');
    assert.deepEqual(m.selectedIds(), ['a']);
    m.toggle('c');
    assert.deepEqual(m.selectedIds(), ['a', 'c']);
    m.selectAll();
    assert.deepEqual(m.selectedIds(), ['a', 'b', 'c']);
    m.clear();
    assert.equal(m.size, 0);
});

test('createSelectionModel range selection uses the anchor and prunes stale ids', () => {
    const m = createSelectionModel(['a', 'b', 'c', 'd']);
    m.setAnchor(1).selectRange(3);
    assert.deepEqual(m.selectedIds(), ['b', 'c', 'd']);
    m.setAnchor(0).selectRange(2, true);
    assert.deepEqual(m.selectedIds(), ['a', 'b', 'c', 'd']);
    m.setItems(['c', 'd', 'e']);
    assert.deepEqual(m.selectedIds(), ['c', 'd']);
    assert.equal(m.focusIndex, 2);
});

test('resolveFileManagerKey maps navigation, shift ranges and shortcuts', () => {
    assert.equal(resolveFileManagerKey({ key: 'ArrowDown' }), 'move-next');
    assert.equal(resolveFileManagerKey({ key: 'ArrowUp', shiftKey: true }), 'range-prev');
    assert.equal(resolveFileManagerKey({ key: 'End' }), 'move-last');
    assert.equal(resolveFileManagerKey({ key: 'Home' }), 'move-first');
    assert.equal(resolveFileManagerKey({ key: ' ' }), 'toggle-select');
    assert.equal(resolveFileManagerKey({ key: 'a', ctrlKey: true }), 'select-all');
    assert.equal(resolveFileManagerKey({ key: 'F2' }), 'rename');
    assert.equal(resolveFileManagerKey({ key: 'Delete' }), 'delete');
    assert.equal(resolveFileManagerKey({ key: 'Enter' }), 'open');
    assert.equal(resolveFileManagerKey({ key: 'x', ctrlKey: true }), null);
    assert.equal(resolveFileManagerKey({ key: 'ArrowDown', altKey: true }), null);
});

test('bindFileManagerKeyboard moves focus with roving tabindex and ARIA', () => {
    const container = makeCards(['a', 'b', 'c']);
    const binding = bindFileManagerKeyboard(container);
    const cards = container.querySelectorAll('[data-item-id]');
    assert.equal(container.getAttribute('role'), 'listbox');
    assert.equal(container.getAttribute('aria-multiselectable'), 'true');
    cards[0].focus();
    key(cards[0], 'ArrowDown');
    assert.equal(document.activeElement?.dataset?.itemId, 'b', 'focus moves to next card');
    assert.equal(cards[1].tabIndex, 0);
    assert.equal(cards[0].tabIndex, -1);
    key(cards[1], 'End');
    assert.equal(document.activeElement?.dataset?.itemId, 'c');
    key(cards[2], 'Home');
    assert.equal(document.activeElement?.dataset?.itemId, 'a');
    binding.destroy();
    container.remove();
});

test('bindFileManagerKeyboard supports space, ctrl+a, range and escape', () => {
    const container = makeCards(['a', 'b', 'c', 'd']);
    const binding = bindFileManagerKeyboard(container);
    const cards = container.querySelectorAll('[data-item-id]');
    cards[0].focus();
    key(cards[0], ' ');
    assert.deepEqual(binding.model.selectedIds(), ['a']);
    assert.equal(cards[0].classList.contains('is-selected'), true);
    assert.equal(cards[0].getAttribute('aria-selected'), 'true');
    assert.equal(cards[0].querySelector('input').checked, true);

    key(cards[0], 'ArrowDown', { shiftKey: true });
    key(cards[1], 'ArrowDown', { shiftKey: true });
    assert.deepEqual(binding.model.selectedIds(), ['a', 'b', 'c']);

    key(cards[1], 'a', { ctrlKey: true });
    assert.deepEqual(binding.model.selectedIds(), ['a', 'b', 'c', 'd']);

    key(cards[0], 'Escape');
    assert.deepEqual(binding.model.selectedIds(), []);
    binding.destroy();
    container.remove();
});

test('bindFileManagerKeyboard dispatches open/rename/delete requests', () => {
    const container = makeCards(['a', 'b']);
    const calls = [];
    const events = [];
    container.addEventListener(FILE_MANAGER_EVENTS.open, (e) => events.push(['open', e.detail.id]));
    container.addEventListener(FILE_MANAGER_EVENTS.rename, (e) => events.push(['rename', e.detail.ids]));
    container.addEventListener(FILE_MANAGER_EVENTS.delete, (e) => events.push(['delete', e.detail.ids]));
    const binding = bindFileManagerKeyboard(container, {
        onOpen: (d) => calls.push(['open', d.id]),
        onRename: (d) => calls.push(['rename', d.ids]),
        onDelete: (d) => calls.push(['delete', d.ids]),
    });
    const cards = container.querySelectorAll('[data-item-id]');
    cards[0].focus();
    key(cards[0], ' ');
    key(cards[0], 'Enter');
    key(cards[0], 'F2');
    key(cards[0], 'Delete');
    assert.deepEqual(calls, [
        ['open', 'a'],
        ['rename', ['a']],
        ['delete', ['a']],
    ]);
    assert.deepEqual(events, [
        ['open', 'a'],
        ['rename', ['a']],
        ['delete', ['a']],
    ]);
    binding.destroy();
    container.remove();
});

test('dashboard wires the keyboard model onto the items host', () => {
    const source = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexistash/stash-home.js', import.meta.url),
        'utf8',
    );
    assert.match(source, /bindFileManagerKeyboard\(items, \{/);
    assert.match(source, /root\.fileManager = fileManager/);
});
