/**
 * PlexiBoard tools: palette active state, pointer selection, and keyboard
 * shortcuts that stay out of text fields and browser modifiers.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    BOARD_TOOLS,
    attachToolShortcuts,
    isTypingTarget,
    normalizeTool,
    renderToolPalette,
    setActiveTool,
    toolForShortcut,
} = await import('../../src/js/suite/apps/plexiboard/tools.js');

test('the palette declares eight tools with unique shortcuts', () => {
    assert.equal(BOARD_TOOLS.length, 8);
    assert.equal(new Set(BOARD_TOOLS.map((tool) => tool.id)).size, 8);
    assert.equal(new Set(BOARD_TOOLS.map((tool) => tool.shortcut)).size, 8);
    assert.equal(normalizeTool('pen'), 'pen');
    assert.equal(normalizeTool('nonsense'), 'select');
    assert.equal(toolForShortcut('p'), 'pen');
    assert.equal(toolForShortcut('P'), 'pen');
    assert.equal(toolForShortcut('1'), null);
});

test('isTypingTarget recognizes inputs, selects and contenteditable', () => {
    assert.equal(isTypingTarget(null), false);
    const input = document.createElement('input');
    const div = document.createElement('div');
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    assert.equal(isTypingTarget(input), true);
    assert.equal(isTypingTarget(div), false);
    assert.equal(isTypingTarget(editable), true);
});

test('renderToolPalette renders active state and fires onSelect', () => {
    const selected = [];
    const palette = renderToolPalette({ active: 'pen', onSelect: (id) => selected.push(id) });
    assert.equal(palette.dataset.activeTool, 'pen');
    const buttons = palette.querySelectorAll('.plexiboard-tool');
    assert.equal(buttons.length, 8);
    assert.equal(buttons[0].getAttribute('aria-pressed'), 'false');
    assert.equal(buttons[1].getAttribute('aria-pressed'), 'true');
    assert.ok(buttons[1].classList.contains('is-active'));
    assert.equal(buttons[1].title, 'Pen (P)');
    buttons[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.deepEqual(selected, ['select']);

    setActiveTool(palette, 'frame');
    assert.equal(palette.dataset.activeTool, 'frame');
    assert.equal(palette.querySelector('[data-tool="pen"]').getAttribute('aria-pressed'), 'false');
    assert.equal(palette.querySelector('[data-tool="frame"]').getAttribute('aria-pressed'), 'true');
    setActiveTool(palette, 'bogus');
    assert.equal(palette.dataset.activeTool, 'select', 'unknown ids fall back to select');
});

test('renderToolPalette disables every button when requested', () => {
    const palette = renderToolPalette({ disabled: true, onSelect: () => { throw new Error('no'); } });
    assert.equal(palette.querySelectorAll('button').length, 8, 'disabled palette still renders all eight tool buttons');
    assert.ok([...palette.querySelectorAll('button')].every((button) => button.disabled));
});

test('attachToolShortcuts selects tools, ignores typing/modifiers, and detaches', () => {
    const selected = [];
    const detach = attachToolShortcuts(document, { onSelect: (id) => selected.push(id) });
    const key = (options) => new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...options });

    document.body.dispatchEvent(key({ key: 'n' }));
    assert.deepEqual(selected, ['sticky']);

    const input = document.createElement('input');
    document.body.appendChild(input);
    input.dispatchEvent(key({ key: 'p' }));
    document.body.dispatchEvent(key({ key: 'p', ctrlKey: true }));
    assert.deepEqual(selected, ['sticky'], 'typing and shortcuts with modifiers are ignored');
    input.remove();

    detach();
    document.body.dispatchEvent(key({ key: 'v' }));
    assert.deepEqual(selected, ['sticky'], 'detached listener no longer responds');
});
