import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import {
    createShortcutOverlay,
    groupShortcuts,
    isHelpShortcut,
    isTypingTarget,
    SUITE_SHORTCUTS,
} from '../../src/js/suite/shared/shortcuts.js';

test('isHelpShortcut accepts ? and Shift+/ only without modifiers', () => {
    assert.equal(isHelpShortcut({ key: '?' }), true);
    assert.equal(isHelpShortcut({ key: '/', shiftKey: true }), true);
    assert.equal(isHelpShortcut({ key: '?', ctrlKey: true }), false);
    assert.equal(isHelpShortcut({ key: '?', metaKey: true }), false);
    assert.equal(isHelpShortcut({ key: '/', shiftKey: false }), false);
    assert.equal(isHelpShortcut({ key: 'a' }), false);
    assert.equal(isHelpShortcut(null), false);
});

test('isTypingTarget detects editable controls and ignores buttons', () => {
    const window = new Window();
    const input = window.document.createElement('input');
    const button = window.document.createElement('button');
    const editable = window.document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    window.document.body.append(input, button, editable);
    assert.equal(isTypingTarget(input), true);
    assert.equal(isTypingTarget(editable), true);
    assert.equal(isTypingTarget(button), false);
    assert.equal(isTypingTarget(null), false);
});

test('groupShortcuts preserves catalogue order inside each group', () => {
    const groups = groupShortcuts(SUITE_SHORTCUTS);
    assert.deepEqual(groups.map((g) => g.group), ['Global', 'Navigation', 'Search']);
    assert.deepEqual(groups[1].items.map((s) => s.id), ['rail', 'ribbon']);
});

test('shortcut overlay opens, renders groups and closes on Escape', () => {
    const window = new Window();
    globalThis.window = window;
    globalThis.document = window.document;
    const root = window.document.createElement('div');
    window.document.body.appendChild(root);
    const overlay = createShortcutOverlay({ root, doc: window.document });

    overlay.open();
    assert.equal(root.classList.contains('hidden'), false);
    assert.equal(root.querySelectorAll('.suite-shortcuts-group').length, 3);
    assert.equal(root.querySelectorAll('dt kbd').length, SUITE_SHORTCUTS.length);
    assert.ok(window.document.activeElement === root.querySelector('.suite-shortcuts-close'));

    root.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(overlay.isOpen(), false);
    assert.equal(root.classList.contains('hidden'), true);
});
