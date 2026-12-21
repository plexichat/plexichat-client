import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    RIBBON_SHORTCUTS,
    comboFromEvent,
    createShortcutRegistry,
    installShortcuts,
    normalizeCombo,
} = await import('../../src/js/suite/apps/plexisum/local-viewer/shortcuts.js');

function key(comboInit, target) {
    const event = new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...comboInit });
    if (target) Object.defineProperty(event, 'target', { value: target });
    return event;
}

test('combo normalization accepts aliases and orders modifiers', () => {
    assert.equal(normalizeCombo('ctrl+shift+e'), 'Ctrl+Shift+E');
    assert.equal(normalizeCombo('Cmd+Option+I'), 'Alt+Meta+I');
    assert.equal(normalizeCombo('Shift+/'), 'Shift+/');
    const event = key({ key: 'E', ctrlKey: true, shiftKey: true });
    assert.equal(comboFromEvent(event), 'Ctrl+Shift+E');
});

test('registry dispatches only matching combos and never fires inside text inputs', () => {
    const registry = createShortcutRegistry();
    let calls = 0;
    registry.register({ id: 'export', combo: 'Ctrl+Shift+E', label: 'Export', handler: () => { calls += 1; } });
    registry.register({ id: 'help', combo: 'Shift+/', label: 'Help', handler: () => {}, allowInInput: true });

    const hit = key({ key: 'E', ctrlKey: true, shiftKey: true });
    const handled = registry.handleKey(hit);
    assert.equal(handled.id, 'export');
    assert.equal(calls, 1);
    assert.equal(hit.defaultPrevented, true);
    assert.equal(registry.handleKey(key({ key: 'e', ctrlKey: true })), null);

    const input = window.document.createElement('input');
    window.document.body.appendChild(input);
    assert.equal(registry.handleKey(key({ key: 'E', ctrlKey: true, shiftKey: true }, input)), null);
    assert.equal(calls, 1);
    assert.ok(registry.handleKey(key({ key: '/', shiftKey: true }, input)), 'help is allowed in inputs');
    assert.deepEqual(registry.list().map((b) => b.id), ['export', 'help']);
    assert.equal(registry.invoke('export') && calls, 2);
});

test('installShortcuts binds the catalog and gives every toolbar button a combo', () => {
    const toolbar = window.document.createElement('div');
    const back = window.document.createElement('button');
    back.textContent = '← Back';
    const download = window.document.createElement('button');
    download.textContent = 'Download';
    toolbar.append(back, download);
    window.document.body.appendChild(toolbar);
    const calls = [];
    back.addEventListener('click', () => calls.push('back'));
    const api = {
        openExportDialog: () => calls.push('export-dialog'),
        downloadFile: () => calls.push('download'),
    };
    const { registry, assignment } = installShortcuts({ api, toolbar });
    assert.equal(RIBBON_SHORTCUTS.every((a) => registry.byId(a.id)), true);
    assert.equal(assignment.get('Alt+Shift+1'), 'ribbon-0');

    window.document.dispatchEvent(key({ key: 'E', ctrlKey: true, shiftKey: true }));
    window.document.dispatchEvent(key({ key: 'S', ctrlKey: true }));
    window.document.dispatchEvent(key({ key: '1', altKey: true, shiftKey: true }));
    assert.deepEqual(calls, ['export-dialog', 'download', 'back']);

    api.disposeShortcuts();
    window.document.dispatchEvent(key({ key: 'E', ctrlKey: true, shiftKey: true }));
    assert.equal(calls.length, 3, 'dispose removes the document listener');
});

test('shortcut help overlay lists groups and closes on Escape', () => {
    const toolbar = window.document.createElement('div');
    window.document.body.appendChild(toolbar);
    const api = {};
    const { openShortcutHelp } = installShortcuts({ api, toolbar });
    const overlay = openShortcutHelp();
    assert.equal(overlay.querySelector('[role="dialog"]').getAttribute('aria-modal'), 'true');
    assert.match(overlay.textContent, /Export…/);
    assert.match(overlay.textContent, /Keyboard shortcuts/);
    assert.match(overlay.textContent, /Ctrl\+Shift\+E/);
    assert.ok(window.document.activeElement === overlay.querySelector('.pssh-close'));
    overlay.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(window.document.body.contains(overlay), false);
    api.disposeShortcuts();
});

test('the shipped ribbon catalogue never steals ? from a text field', () => {
    const toolbar = window.document.createElement('div');
    window.document.body.appendChild(toolbar);
    const api = {};
    installShortcuts({ api, toolbar });

    const input = window.document.createElement('input');
    input.type = 'text';
    window.document.body.appendChild(input);
    input.focus();

    // Real dispatch through the document-level capture listener installed by
    // installShortcuts: `?` is Shift+/, and a help binding marked
    // allowInInput cancelled the key and opened the help overlay instead of
    // letting the formula bar or a dialog field receive the character.
    const typing = new window.KeyboardEvent('keydown', {
        key: '?', shiftKey: true, bubbles: true, cancelable: true,
    });
    input.dispatchEvent(typing);

    assert.equal(typing.defaultPrevented, false, 'the text field keeps the ? key');
    assert.equal(
        window.document.querySelector('.plexisum-shortcut-help'),
        null,
        'typing ? must not open the help overlay',
    );
    api.disposeShortcuts();
    input.remove();
    toolbar.remove();
});
