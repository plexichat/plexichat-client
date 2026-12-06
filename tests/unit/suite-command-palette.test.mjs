import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import {
    clearSuiteActions,
    listSuiteActions,
    registerSuiteAction,
    runSuiteAction,
    unregisterSuiteAction,
} from '../../src/js/suite/shared/actions.js';
import {
    createCommandPalette,
    filterPaletteCommands,
    isPaletteShortcut,
} from '../../src/js/suite/shared/command-palette.js';

const COMMANDS = [
    { id: 'suite.home', label: 'Go to Suite home', group: 'Navigate', keywords: ['launcher'] },
    { id: 'suite.open.plexisum', label: 'Open PlexiSum', group: 'Apps', hint: 'S' },
    { id: 'suite.search', label: 'Search PlexiSuite', group: 'Find' },
];

function makeDom() {
    const window = new Window();
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.HTMLElement = window.HTMLElement;
    const root = window.document.createElement('div');
    window.document.body.appendChild(root);
    return { window, root };
}

test('registry registers, lists, runs and removes actions by id', () => {
    clearSuiteActions();
    let calls = 0;
    const action = registerSuiteAction({
        id: 'demo.run',
        label: 'Run demo',
        keywords: ['abc'],
        run: (value) => { calls += value; },
    });
    assert.equal(action.id, 'demo.run');
    assert.equal(listSuiteActions().length, 1);
    assert.equal(runSuiteAction('demo.run', 3), true);
    assert.equal(calls, 3);
    assert.equal(runSuiteAction('missing'), false);
    assert.equal(unregisterSuiteAction('demo.run'), true);
    assert.equal(listSuiteActions().length, 0);
    assert.equal(registerSuiteAction({ label: 'no id', run() {} }), null);
    assert.equal(registerSuiteAction({ id: 'no-run', label: 'x' }), null);
});

test('filterPaletteCommands matches labels, keywords and groups', () => {
    assert.deepEqual(
        filterPaletteCommands(COMMANDS, '').map((c) => c.id),
        COMMANDS.map((c) => c.id),
    );
    assert.deepEqual(filterPaletteCommands(COMMANDS, 'HOME').map((c) => c.id), ['suite.home']);
    assert.deepEqual(filterPaletteCommands(COMMANDS, 'launcher').map((c) => c.id), ['suite.home']);
    assert.deepEqual(filterPaletteCommands(COMMANDS, 'apps').map((c) => c.id), ['suite.open.plexisum']);
    assert.equal(filterPaletteCommands(COMMANDS, 'nothing-here').length, 0);
});

test('isPaletteShortcut only accepts Ctrl/Cmd+K without extra modifiers', () => {
    assert.equal(isPaletteShortcut({ key: 'k', ctrlKey: true }), true);
    assert.equal(isPaletteShortcut({ key: 'K', metaKey: true }), true);
    assert.equal(isPaletteShortcut({ key: 'k', ctrlKey: true, shiftKey: true }), false);
    assert.equal(isPaletteShortcut({ key: 'k', ctrlKey: true, altKey: true }), false);
    assert.equal(isPaletteShortcut({ key: 'p', ctrlKey: true }), false);
    assert.equal(isPaletteShortcut({ key: 'k' }), false);
});

test('palette opens, filters, navigates, runs and restores focus', () => {
    const { window, root } = makeDom();
    const trigger = window.document.createElement('button');
    window.document.body.appendChild(trigger);
    trigger.focus();

    const runs = [];
    const palette = createCommandPalette({
        root,
        doc: window.document,
        commands: () => COMMANDS,
        onRun: (command) => runs.push(command.id),
    });

    palette.open();
    assert.equal(palette.isOpen(), true);
    assert.equal(root.classList.contains('hidden'), false);
    assert.ok(window.document.activeElement === root.querySelector('.suite-palette-input'));
    assert.equal(root.querySelectorAll('.suite-palette-item').length, COMMANDS.length);

    const input = root.querySelector('.suite-palette-input');
    assert.equal(input.getAttribute('aria-activedescendant'), 'suite-palette-opt-0');
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    assert.equal(input.getAttribute('aria-activedescendant'), 'suite-palette-opt-1');

    input.value = 'home';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(root.querySelectorAll('.suite-palette-item').length, 1);
    assert.equal(input.getAttribute('aria-activedescendant'), 'suite-palette-opt-0');

    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.deepEqual(runs, ['suite.home']);
    assert.equal(palette.isOpen(), false);
    assert.ok(trigger === window.document.activeElement);

    palette.open();
    root.querySelector('.suite-palette-input').dispatchEvent(
        new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    assert.equal(palette.isOpen(), false);
    palette.destroy();
});
