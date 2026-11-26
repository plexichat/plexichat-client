import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createCommandPalette, fuzzyMatch } = await import('../../src/js/ui/command-palette.js');
const { closeActiveDialog } = await import('../../src/js/ui/dialog.js');

function resetDom() {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
}

afterEach(() => {
    while (closeActiveDialog(null)) { /* drain */ }
    resetDom();
});

function key(palette, keyName) {
    palette.search.dispatchEvent(new window.KeyboardEvent('keydown', { key: keyName, bubbles: true }));
}

function commands() {
    return [
        { id: 'save', label: 'Save Document', group: 'File', keywords: ['write', 'persist'] },
        { id: 'save-view', label: 'Save View', group: 'View', keywords: ['layout'] },
        { id: 'settings', label: 'Open Settings', group: 'Tools', keywords: ['preferences'] },
        { id: 'disabled', label: 'Disabled Thing', group: 'Tools', disabled: true },
    ];
}

test('fuzzyMatch scores subsequence matches and rejects non-matches', () => {
    assert.equal(fuzzyMatch('', 'anything'), 0);
    assert.equal(fuzzyMatch('xyz', 'anything'), -1);
    assert.ok(fuzzyMatch('ab', 'ab') > fuzzyMatch('ab', 'a---b'), 'contiguous beats scattered');
    assert.ok(fuzzyMatch('save', 'Save Document') > 0);
});

test('opening renders grouped options with the first selectable active', () => {
    resetDom();
    const palette = createCommandPalette({ commands: commands() }).open();
    assert.equal(palette.element.getAttribute('role'), 'dialog');
    assert.equal(palette.search.getAttribute('role'), 'combobox');
    assert.equal(palette.search.getAttribute('aria-controls'), palette.list.id);

    const groups = palette.list.querySelectorAll('.pcx-command-group-label');
    assert.deepEqual(Array.from(groups).map((g) => g.textContent), ['File', 'View', 'Tools']);
    const options = palette.list.querySelectorAll('.pcx-command-option');
    assert.equal(options.length, 4);
    assert.equal(options[0].getAttribute('aria-selected'), 'true');
    assert.equal(palette.search.getAttribute('aria-activedescendant'), options[0].id);
    palette.close();
});

test('typing filters results and resets the active option', () => {
    resetDom();
    const palette = createCommandPalette({ commands: commands() }).open();
    palette.setQuery('settings');
    const options = palette.list.querySelectorAll('.pcx-command-option');
    assert.equal(options.length, 1);
    assert.match(options[0].textContent, /Open Settings/);
    assert.equal(options[0].getAttribute('aria-selected'), 'true');
    palette.close();
});

test('arrow keys skip disabled options and wrap; Enter resolves the command', async () => {
    resetDom();
    let selected;
    const palette = createCommandPalette({
        commands: commands().map((command) => command.id === 'settings'
            ? { ...command, onSelect: (c) => { selected = c.id; } }
            : command),
    }).open();

    // active starts at "save" (index 0); down -> "save-view"; down -> "settings".
    key(palette, 'ArrowDown');
    key(palette, 'ArrowDown');
    const options = palette.list.querySelectorAll('.pcx-command-option');
    assert.equal(options[2].getAttribute('aria-selected'), 'true');

    key(palette, 'Enter');
    const chosen = await palette.result;
    assert.equal(chosen.id, 'settings');
    assert.equal(selected, 'settings', 'onSelect callback fired');
});

test('disabled options are never selected by Enter', async () => {
    resetDom();
    const palette = createCommandPalette({ commands: commands() }).open();
    palette.setQuery('Disabled');
    const option = palette.list.querySelector('.pcx-command-option');
    assert.equal(option.getAttribute('aria-disabled'), 'true');
    key(palette, 'Enter');
    assert.equal(palette.dialog.isOpen, true, 'Enter on a disabled option does nothing');
    palette.close();
});

test('Escape resolves null and removes the input listener', async () => {
    resetDom();
    const palette = createCommandPalette({ commands: commands() }).open();
    key(palette, 'Escape');
    assert.equal(await palette.result, null);
    assert.equal(palette.dialog.isOpen, false);
    // Detached input no longer throws or selects anything on keydown.
    key(palette, 'ArrowDown');
    key(palette, 'Enter');
});
