import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createEmptyState } = await import('../../src/js/ui/empty-state.js');

test('renders an accessible icon, title, message and CTA', () => {
    const state = createEmptyState({
        icon: '📭',
        title: 'No messages',
        message: 'Start the conversation.',
        actionLabel: 'New message',
    });
    assert.equal(state.getAttribute('role'), 'status');
    assert.equal(state.querySelector('.pcx-empty-state-icon').getAttribute('aria-hidden'), 'true');
    assert.equal(state.querySelector('.pcx-empty-state-icon').textContent, '📭');
    assert.equal(state.querySelector('.pcx-empty-state-title').textContent, 'No messages');
    assert.equal(state.querySelector('.pcx-empty-state-message').textContent, 'Start the conversation.');
    assert.equal(state.action.textContent, 'New message');
});

test('the CTA calls onAction with the click event', () => {
    let calls = 0;
    let event;
    const state = createEmptyState({
        title: 'Empty',
        actionLabel: 'Create',
        onAction: (e) => { calls += 1; event = e; },
    });
    state.action.click();
    assert.equal(calls, 1);
    assert.ok(event, 'the click event is forwarded');
});

test('an omitted action label produces no button', () => {
    const state = createEmptyState({ title: 'Quiet here' });
    assert.equal(state.action, null);
    assert.equal(state.querySelector('button'), null);
});

test('an icon node is appended rather than stringified', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const state = createEmptyState({ icon: svg, title: 'Node icon' });
    assert.ok(state.querySelector('svg') === svg);
});

test('destroy removes the listener and the element', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    let calls = 0;
    const state = createEmptyState({
        title: 'Gone',
        actionLabel: 'Go',
        onAction: () => { calls += 1; },
    });
    host.appendChild(state);
    state.destroy();
    assert.equal(document.body.contains(state), false);
    state.action.click();
    assert.equal(calls, 0, 'listener removed on destroy');
});
