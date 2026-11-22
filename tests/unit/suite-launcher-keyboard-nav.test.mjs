import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const {
    moveFocus,
    resolveFileKey,
    applyRovingFocus,
    attachKeyboardNav,
} = await import('../../src/js/suite/launcher/keyboard-nav.js');

test('moveFocus walks a flat list with clamped edges and Home/End', () => {
    const state = { index: 0, count: 4, columns: 1 };
    assert.equal(moveFocus('ArrowRight', state).index, 1);
    assert.equal(moveFocus('ArrowLeft', state).index, 0, 'clamps at start');
    assert.equal(moveFocus('ArrowRight', { index: 3, count: 4, columns: 1 }).index, 3, 'clamps at end');
    assert.equal(moveFocus('ArrowDown', state).index, 1);
    assert.equal(moveFocus('ArrowUp', { index: 2, count: 4, columns: 1 }).index, 1);
    assert.equal(moveFocus('Home', { index: 2, count: 4 }).index, 0);
    assert.equal(moveFocus('End', { index: 1, count: 4 }).index, 3);
    assert.equal(moveFocus('Tab', state).changed, false);
});

test('moveFocus uses columns for two-dimensional grid navigation', () => {
    const grid = { index: 0, count: 9, columns: 3 };
    assert.equal(moveFocus('ArrowRight', grid).index, 1);
    assert.equal(moveFocus('ArrowDown', grid).index, 3);
    assert.equal(moveFocus('ArrowDown', { index: 7, count: 9, columns: 3 }).index, 7, 'clamps past last row');
    assert.equal(moveFocus('ArrowRight', { index: 2, count: 9, columns: 3 }).index, 2, 'does not wrap rows');
    assert.equal(moveFocus('ArrowLeft', { index: 3, count: 9, columns: 3 }).index, 3, 'does not wrap back a row');
});

test('resolveFileKey maps file-manager commands', () => {
    const base = { index: 2, count: 6, columns: 1 };
    assert.deepEqual(
        { type: resolveFileKey('Enter', base).type, preventDefault: resolveFileKey('Enter', base).preventDefault },
        { type: 'open', preventDefault: true },
    );
    assert.equal(resolveFileKey(' ', base).type, 'toggle');
    assert.equal(resolveFileKey('Delete', base).type, 'delete');
    assert.equal(resolveFileKey('Backspace', base).type, 'delete');
    assert.equal(resolveFileKey('F2', base).type, 'rename');
    assert.equal(resolveFileKey('Escape', base).type, 'clear');
    assert.equal(resolveFileKey('ArrowDown', base).type, 'move');
    assert.equal(resolveFileKey('q', base).type, 'none');
});

test('applyRovingFocus sets a single tab stop and a visible focus class', () => {
    const window = new Window();
    globalThis.document = window.document;
    const host = window.document.createElement('div');
    for (let i = 0; i < 3; i += 1) {
        const node = window.document.createElement('div');
        node.dataset.itemId = String(i);
        host.appendChild(node);
    }
    applyRovingFocus(host, 1, '[data-item-id]');
    const nodes = [...host.querySelectorAll('[data-item-id]')];
    assert.deepEqual(nodes.map((n) => n.tabIndex), [-1, 0, -1]);
    assert.equal(nodes[1].classList.contains('is-keyboard-focused'), true);
    assert.equal(nodes[0].classList.contains('is-keyboard-focused'), false);
    applyRovingFocus(host, -1, '[data-item-id]');
    assert.equal(host.querySelector('.is-keyboard-focused'), null);
});

test('attachKeyboardNav dispatches commands for the focused item and cleans up', () => {
    const window = new Window();
    globalThis.document = window.document;
    const host = window.document.createElement('div');
    for (let i = 0; i < 3; i += 1) {
        const node = window.document.createElement('div');
        node.dataset.itemId = String(i);
        host.appendChild(node);
    }
    const seen = [];
    const cleanup = attachKeyboardNav(host, {
        onOpen: (n, i) => seen.push(['open', i]),
        onToggle: (n, i) => seen.push(['toggle', i]),
        onDelete: (n, i) => seen.push(['delete', i]),
        onRename: (n, i) => seen.push(['rename', i]),
        onEscape: () => seen.push(['escape']),
    });
    const press = (key, target = host) => {
        const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        return event;
    };
    press('ArrowRight');
    assert.equal(press('Enter').defaultPrevented, true);
    press(' ');
    press('F2');
    press('Delete');
    press('Escape');
    assert.deepEqual(seen, [
        ['open', 0], ['toggle', 0], ['rename', 0], ['delete', 0], ['escape'],
    ]);

    // Inputs keep their native keys.
    const input = window.document.createElement('input');
    host.appendChild(input);
    press('Delete', input);
    assert.equal(seen.length, 5);

    cleanup();
    press('Enter');
    assert.equal(seen.length, 5, 'cleanup removes the handler');
});
