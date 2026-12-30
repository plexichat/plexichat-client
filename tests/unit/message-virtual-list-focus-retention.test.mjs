// Focus-management regression for the windowed message list
// (modules/messages/message-virtual-list.js): a window swap reconciles rows by
// message id, but the rebuilt fragment replaces list.innerHTML, which detaches
// the mounted rows for a moment. Detaching the focused row blurs it, so a
// keyboard user who scrolled while a message row (or one of its controls) had
// focus was dropped onto <body> even when the exact row stayed mounted -- and a
// repaint that rebuilt the row lost focus entirely. The shared windowed list
// (ui/bounded-list.js) already guards its swap this way. Scalar/attribute
// assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

await import('../../src/js/modules/messages/message-virtual-list.js');
const VirtualList = window.MessageVirtualList;

const ESTIMATE = 80;
const VIEWPORT_HEIGHT = 600;
const TOTAL = 500;

function makeMessages(count) {
    return Array.from({ length: count }, (_, i) => ({ id: `m-${i}`, content: `msg ${i}` }));
}

function createRow(message) {
    const el = document.createElement('div');
    el.className = 'message';
    el.tabIndex = 0;
    el.dataset.messageId = message.id;
    el.textContent = message.content;
    return el;
}

function mount(scrollTop = 0, options = {}) {
    document.body.innerHTML = '';
    const container = document.createElement('div');
    container.className = 'messages-container';
    let top = scrollTop;
    Object.defineProperty(container, 'clientHeight', {
        configurable: true,
        get() { return VIEWPORT_HEIGHT; },
    });
    Object.defineProperty(container, 'scrollTop', {
        configurable: true,
        get() { return top; },
        set(value) { top = Math.max(0, Number(value) || 0); },
    });
    const list = document.createElement('div');
    list.id = 'messages-list';
    container.appendChild(list);
    document.body.appendChild(container);
    const messages = makeMessages(TOTAL);
    const viewport = { scrollTop, clientHeight: VIEWPORT_HEIGHT };
    VirtualList.renderWindow(list, messages, createRow, viewport,
        Object.assign({ estimate: ESTIMATE, buffer: 5, container }, options));
    return { container, list, messages, viewport };
}

test('a scroll window swap keeps focus on the surviving message row', () => {
    const { container, list } = mount(0);
    const row = list.querySelector('[data-message-id="m-10"]');
    assert.equal(Boolean(row), true, 'the target row is mounted before the swap');
    row.focus();
    assert.equal(document.activeElement === row, true, 'premise: the row holds focus');

    // 480px moves the slice from [0,13) to [1,19): m-10 survives the swap.
    container.scrollTop = ESTIMATE * 6;
    const result = VirtualList.updateFromList(list);
    assert.equal(result.changed, true, 'the scroll actually moved the window');

    assert.equal(list.querySelector('[data-message-id="m-10"]') === row, true,
        'm-10 is the same node after the swap');
    assert.equal(row.isConnected, true, 'm-10 is still in the document');
    assert.equal(document.activeElement === row, true,
        'focus stays on the surviving row, not <body>');
    assert.equal(container.scrollTop, ESTIMATE * 6, 'the scroll offset is still restored');
});

test('a repaint that rebuilds the focused row hands focus to the rebuilt row', () => {
    const options = {
        rowSignature: (message) => message.content,
        reuseUnchanged: true,
        reuseKey: 'test/signature',
        channelId: 'c1',
    };
    const { list, messages, viewport } = mount(0, options);
    const row = list.querySelector('[data-message-id="m-10"]');
    row.focus();
    assert.equal(document.activeElement === row, true, 'premise: the row holds focus');

    // Editing the message changes its signature, so the repaint rebuilds it.
    messages[10] = { id: 'm-10', content: 'edited' };
    VirtualList.renderWindow(list, messages, createRow, viewport,
        Object.assign({ estimate: ESTIMATE, buffer: 5 }, options));

    const rebuilt = list.querySelector('[data-message-id="m-10"]');
    assert.equal(rebuilt !== row, true, 'premise: the focused row was rebuilt');
    assert.equal(document.activeElement === rebuilt, true,
        'focus follows the message into its rebuilt row instead of <body>');
});

test('a window swap never steals focus from outside the list', () => {
    const { container, list } = mount(0);
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();

    container.scrollTop = ESTIMATE * 6;
    VirtualList.updateFromList(list);

    assert.equal(document.activeElement === outside, true,
        'focus outside the message list is untouched by the swap');
});
