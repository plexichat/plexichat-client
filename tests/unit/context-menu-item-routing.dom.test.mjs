// Regression tests for context-menu row dispatch.
//
// ContextMenu.show() used to resolve a clicked row back to its item with
// `items.find(i => i.action === el.dataset.action)`. `action` is only unique by
// convention, so any menu built from a repeated action id dispatched every row
// to the FIRST matching handler. The reaction hover list
// (MessageReactions.showReactionList) renders one row per emoji, all with
// `action: 'reaction'` — clicking the third reaction toggled the first one.
// Rows are now dispatched by their index in the `items` array.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
Object.defineProperty(window, 'innerHeight', { value: 720, configurable: true });
window.escapeHtml = (value) => String(value ?? '');
window.escapeAttribute = (value) => String(value ?? '');

await import('../../src/js/ui/context-menu.js');
const ContextMenu = window.ContextMenu;

function mountMenu() {
    document.body.innerHTML = `
        <div id="context-menu" class="context-menu hidden">
            <div class="context-menu-items"></div>
        </div>
    `;
    const el = document.getElementById('context-menu');
    Object.defineProperty(el, 'offsetWidth', { value: 200, configurable: true });
    Object.defineProperty(el, 'offsetHeight', { value: 180, configurable: true });
    ContextMenu.element = el;
    ContextMenu._isOpen = false;
    return el;
}

function rows() {
    return Array.from(
        ContextMenu.element.querySelectorAll('.context-menu-item:not(.loading-item)'),
    );
}

test('every row runs its own handler when the items share one action id', () => {
    mountMenu();
    const calls = [];
    const reactions = [
        { emoji: 'thumbsup', count: 1, me: true },
        { emoji: 'tada', count: 2, me: false },
        { emoji: 'eyes', count: 3, me: false },
    ];
    // Exactly how MessageReactions.showReactionList builds its items.
    const items = reactions.map((r) => ({
        label: `${r.emoji} ${r.count}`,
        action: 'reaction',
        handler: () => calls.push(r.emoji),
    }));

    ContextMenu.show(100, 100, items);

    const rendered = rows();
    assert.equal(rendered.length, 3);
    rendered[2].click();
    assert.deepEqual(calls, ['eyes'], 'clicking the third row must run the third handler');

    calls.length = 0;
    rows()[0].click();
    assert.deepEqual(calls, ['thumbsup']);
});

test('rows still dispatch correctly when separators shift the item index', () => {
    mountMenu();
    const calls = [];
    const items = [
        { label: 'Reply', action: 'reply', handler: () => calls.push('reply') },
        { separator: true },
        { label: 'Copy Text', action: 'copy', handler: () => calls.push('copy') },
        { separator: true },
        { label: 'Delete', action: 'delete', danger: true, handler: () => calls.push('delete') },
    ];

    ContextMenu.show(100, 100, items);

    const rendered = rows();
    assert.equal(rendered.length, 3, 'separators are not clickable rows');
    rendered[1].click();
    assert.deepEqual(calls, ['copy']);
    rendered[2].click();
    assert.deepEqual(calls, ['copy', 'delete']);
});

test('a loading placeholder row is inert and never resolves an item', () => {
    mountMenu();
    const calls = [];
    const items = [
        { loading: true, label: 'Loading...', action: 'loading' },
        { label: 'Reply', action: 'reply', handler: () => calls.push('reply') },
    ];

    ContextMenu.show(100, 100, items);

    const loading = ContextMenu.element.querySelector('.loading-item');
    assert.ok(loading, 'the loading placeholder is rendered');
    loading.click();
    assert.deepEqual(calls, [], 'a placeholder row runs no handler');

    rows()[0].click();
    assert.deepEqual(calls, ['reply']);
});

test('rows without an action id still dispatch to their own handler', () => {
    mountMenu();
    const calls = [];
    const items = [
        { label: 'First', handler: () => calls.push('first') },
        { label: 'Second', handler: () => calls.push('second') },
    ];

    ContextMenu.show(100, 100, items);

    rows()[1].click();
    assert.deepEqual(calls, ['second']);
});

test('data-action stays on the row as a DOM hook', () => {
    mountMenu();
    ContextMenu.show(100, 100, [
        { label: 'Online', action: 'online', handler() {} },
        { label: 'Away', action: 'away', handler() {} },
    ]);

    const rendered = rows();
    assert.equal(rendered[0].dataset.action, 'online');
    assert.equal(rendered[1].dataset.action, 'away');
});