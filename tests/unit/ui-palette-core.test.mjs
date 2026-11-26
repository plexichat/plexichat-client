import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;

const {
    filterCommands,
    rankCommands,
    groupCommands,
    renderKeyboardHint,
    isPaletteShortcut,
    createUsageStore,
    createCommandPalette,
} = await import('../../src/js/ui/palette-core.js');

const COMMANDS = [
    { id: 'view.channels', label: 'View channels', group: 'Navigate', keywords: ['sidebar'] },
    { id: 'view.members', label: 'View members', group: 'Navigate', hint: ['Ctrl', 'M'] },
    {
        id: 'theme',
        label: 'Change theme',
        group: 'Appearance',
        children: [
            { id: 'theme.dark', label: 'Dark theme', group: 'Appearance' },
            { id: 'theme.light', label: 'Light theme', group: 'Appearance' },
        ],
    },
    { id: 'search', label: 'Search messages', group: 'Find', keys: 'Ctrl /', keywords: ['find'] },
];

test('filterCommands matches labels, keywords and groups across tokens', () => {
    assert.deepEqual(filterCommands(COMMANDS, '').map((c) => c.id), COMMANDS.map((c) => c.id));
    assert.deepEqual(filterCommands(COMMANDS, 'MEMBERS').map((c) => c.id), ['view.members']);
    assert.deepEqual(filterCommands(COMMANDS, 'sidebar').map((c) => c.id), ['view.channels']);
    assert.deepEqual(filterCommands(COMMANDS, 'find search').map((c) => c.id), ['search']);
    assert.equal(filterCommands(COMMANDS, 'nope').length, 0);
});

test('groupCommands preserves group and command order with an Other fallback', () => {
    const groups = groupCommands(COMMANDS);
    assert.deepEqual(groups.map((g) => g.name), ['Navigate', 'Appearance', 'Find']);
    assert.deepEqual(groups[0].commands.map((c) => c.id), ['view.channels', 'view.members']);
    assert.equal(groupCommands([{ id: 'x', label: 'X' }])[0].name, 'Other');
});

test('rankCommands favours exact matches and boosts recently used commands', () => {
    const now = 1_000_000;
    const usage = {
        'view.members': { count: 12, lastUsed: now - 1000 },
        theme: { count: 1, lastUsed: now - 30 * 24 * 60 * 60 * 1000 },
    };
    const ranked = rankCommands(COMMANDS, 'view', usage, now);
    assert.equal(ranked[0].id, 'view.members', 'recent frequent command outranks a never-used peer');
    const exact = rankCommands(COMMANDS, 'search messages', {}, now);
    assert.equal(exact[0].id, 'search', 'exact label match wins');
    assert.deepEqual(
        rankCommands(COMMANDS, '', {}, now).map((c) => c.id),
        COMMANDS.map((c) => c.id),
        'empty query keeps original order',
    );
});

test('renderKeyboardHint renders each key as a kbd element', () => {
    const hint = renderKeyboardHint(['Ctrl', 'K']);
    assert.equal(hint.className, 'pcx-palette-hint');
    assert.deepEqual(
        Array.from(hint.querySelectorAll('kbd')).map((k) => k.textContent),
        ['Ctrl', 'K'],
    );
    assert.equal(renderKeyboardHint('Ctrl /').querySelectorAll('kbd').length, 2);
});

test('isPaletteShortcut accepts only Ctrl/Cmd+K without extra modifiers', () => {
    assert.equal(isPaletteShortcut({ key: 'k', ctrlKey: true }), true);
    assert.equal(isPaletteShortcut({ key: 'K', metaKey: true }), true);
    assert.equal(isPaletteShortcut({ key: 'k', ctrlKey: true, shiftKey: true }), false);
    assert.equal(isPaletteShortcut({ key: 'k', ctrlKey: true, altKey: true }), false);
    assert.equal(isPaletteShortcut({ key: 'p', ctrlKey: true }), false);
    assert.equal(isPaletteShortcut({ key: 'k' }), false);
});

test('createUsageStore records counts and last-used timestamps', () => {
    const usage = createUsageStore();
    usage.record('a', 100);
    usage.record('a', 200);
    assert.deepEqual(usage.get('a'), { count: 2, lastUsed: 200 });
    assert.equal(usage.get('missing'), null);
    usage.clear();
    assert.equal(usage.get('a'), null);
});

test('palette opens grouped, renders hints, navigates, runs and restores focus', () => {
    const trigger = window.document.createElement('button');
    window.document.body.appendChild(trigger);
    trigger.focus();

    const runs = [];
    const root = window.document.createElement('div');
    window.document.body.appendChild(root);
    const palette = createCommandPalette({
        root,
        doc: window.document,
        commands: COMMANDS,
        onRun: (command) => runs.push(command.id),
        now: () => 1000,
    });

    palette.open();
    assert.equal(palette.isOpen(), true);
    assert.equal(root.classList.contains('is-hidden'), false);
    assert.ok(window.document.activeElement === root.querySelector('.pcx-palette-input'));

    assert.deepEqual(
        Array.from(root.querySelectorAll('.pcx-palette-group-label')).map((el) => el.textContent),
        ['Navigate', 'Appearance', 'Find'],
    );
    assert.equal(root.querySelectorAll('.pcx-palette-kbd').length, 4, 'hints from hint and keys render');

    const input = root.querySelector('.pcx-palette-input');
    assert.equal(input.getAttribute('aria-activedescendant'), root.querySelector('.pcx-palette-item').id);
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    const active = root.querySelectorAll('.pcx-palette-item')[1];
    assert.equal(input.getAttribute('aria-activedescendant'), active.id);
    assert.equal(active.getAttribute('aria-selected'), 'true');

    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.deepEqual(runs, ['view.members']);
    assert.equal(palette.isOpen(), false);
    assert.ok(window.document.activeElement === trigger);
    assert.equal(palette.getUsage()['view.members'].count, 1);
    palette.destroy();
});

test('subcommands drill in with breadcrumbs; Escape goes back before closing', () => {
    const root = window.document.createElement('div');
    window.document.body.appendChild(root);
    const palette = createCommandPalette({
        root,
        doc: window.document,
        commands: COMMANDS,
        onRun: () => {},
        now: () => 1000,
    });
    palette.open();
    const input = root.querySelector('.pcx-palette-input');

    input.value = 'theme';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(root.querySelectorAll('.pcx-palette-item').length, 1);
    assert.equal(root.querySelector('.pcx-palette-item').classList.contains('pcx-palette-item--parent'), true);

    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.equal(root.querySelectorAll('.pcx-palette-item').length, 2, 'children shown at drilled level');
    assert.deepEqual(
        Array.from(root.querySelectorAll('.pcx-palette-breadcrumbs .pcx-palette-crumb')).map((b) => b.textContent),
        ['All commands', 'Change theme'],
    );

    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(palette.isOpen(), true, 'Escape at a child level goes back, not closed');
    assert.equal(root.querySelectorAll('.pcx-palette-item').length, 4);

    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(palette.isOpen(), false);
    palette.destroy();
});

test('active option change scrolls the palette row into view (block: nearest)', () => {
    const root = window.document.createElement('div');
    window.document.body.appendChild(root);
    const palette = createCommandPalette({
        root,
        doc: window.document,
        commands: COMMANDS,
        onRun: () => {},
        now: () => 1000,
    });
    palette.open();
    const input = root.querySelector('.pcx-palette-input');
    input.focus();
    const firstId = input.getAttribute('aria-activedescendant');
    assert.ok(firstId, 'the palette opens with an active descendant');

    const calls = [];
    const proto = window.Element.prototype;
    const original = proto.scrollIntoView;
    proto.scrollIntoView = function (arg) { calls.push({ node: this, arg }); };
    try {
        input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        assert.equal(calls.length, 1, 'one scroll-into-view call on active change');
        assert.deepEqual(calls[0].arg, { block: 'nearest' });
        assert.equal(calls[0].node.id, input.getAttribute('aria-activedescendant'),
            'the scrolled node is the new active option');
        assert.notEqual(calls[0].node.id, firstId);
        assert.equal(window.document.activeElement, input, 'focus stays in the palette input');

        calls.length = 0;
        input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        assert.equal(calls.length, 1);
        assert.equal(calls[0].node.id, firstId, 'wrap-around restores the first option');
        assert.equal(input.getAttribute('aria-activedescendant'), firstId);
    } finally {
        proto.scrollIntoView = original;
        palette.destroy();
    }
});
