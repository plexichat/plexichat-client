// Hover/keyboard selection must agree in the shared context menu.
// Rows show :hover styling under the pointer, but keyboard selection is
// the roving _activeIndex + real DOM focus (Enter only activates the row
// that holds focus). Without a mouseenter sync the hovered row and the
// keyboard-active row desync: Enter fires the stale arrow-key row and
// ArrowDown resumes from the stale index instead of the hovered row.
// Mirrors the slash-composer popup, which syncs its selection on mouseenter.
//
// Assertions stay scalar (indices, identity, attribute/class flags).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
Object.defineProperty(window, 'innerHeight', { value: 720, configurable: true });

const { default: ContextMenu } = await import('../../src/js/ui/context-menu.js');

function mount() {
    document.body.innerHTML = `
        <button id="opener">Open</button>
        <div id="context-menu" class="context-menu hidden">
            <div class="context-menu-items"></div>
        </div>
    `;
    const menu = document.getElementById('context-menu');
    Object.defineProperty(menu, 'offsetWidth', { value: 220, configurable: true });
    Object.defineProperty(menu, 'offsetHeight', { value: 220, configurable: true });
    ContextMenu.element = menu;
    ContextMenu._isOpen = false;
    ContextMenu._activeIndex = -1;
    ContextMenu._cachedKey = null;
    ContextMenu._cachedContainer = null;
    ContextMenu._cachedFirstChild = null;
    ContextMenu._cachedChildCount = -1;
    document.getElementById('opener').focus();
    return menu;
}

mount();
ContextMenu.init();

function key(init) {
    document.dispatchEvent(new window.KeyboardEvent('keydown', {
        bubbles: true, cancelable: true, ...init,
    }));
}

function hover(row) {
    row.dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: true }));
}

function navigable() {
    return Array.from(
        document.querySelectorAll('#context-menu .context-menu-item:not(.loading-item)'),
    );
}

test('hovering a row moves keyboard selection and focus to that row', () => {
    mount();
    const activated = [];
    ContextMenu.show(100, 100, [
        { label: 'Reply', action: 'reply', handler: () => activated.push('reply') },
        { separator: true },
        { label: 'Copy Text', action: 'copy', handler: () => activated.push('copy') },
        { label: 'Delete', action: 'delete', handler: () => activated.push('delete') },
    ]);
    const rows = navigable();
    // Navigable indexes skip the separator: Reply=0, Copy=1, Delete=2,
    // even though dataset.itemIndex for Copy is 2 (separator occupies 1).
    assert.equal(rows.length, 3);
    assert.equal(ContextMenu._activeIndex, 0, 'menu opens on the first row');

    hover(rows[1]);

    assert.equal(ContextMenu._activeIndex, 1,
        'hover sets the navigable (not dataset) index of the hovered row');
    assert.equal(document.activeElement === rows[1], true,
        'hover moves real focus to the hovered row so Enter targets it');

    key({ key: 'Enter' });
    assert.deepEqual(activated, ['copy'],
        'Enter after hover activates the hovered row, not the stale first row');
});

test('ArrowDown resumes from the hovered row, not a stale keyboard row', () => {
    mount();
    const activated = [];
    ContextMenu.show(100, 100, [
        { label: 'Reply', action: 'reply', handler: () => activated.push('reply') },
        { label: 'Copy Text', action: 'copy', handler: () => activated.push('copy') },
        { label: 'Delete', action: 'delete', handler: () => activated.push('delete') },
    ]);
    const rows = navigable();

    key({ key: 'ArrowDown' });
    assert.equal(document.activeElement === rows[1], true, 'keyboard is on Copy');

    hover(rows[2]);
    assert.equal(ContextMenu._activeIndex, 2, 'hover overrides the keyboard index');

    key({ key: 'ArrowDown' });
    // Wrapping from the last row lands back on the first; a stale index of 1
    // would instead have (re)landed on Delete, hiding the desync.
    assert.equal(document.activeElement === rows[0], true,
        'ArrowDown wraps from the hovered last row to the first');

    key({ key: 'Enter' });
    assert.deepEqual(activated, ['reply']);
});

test('hovering a submenu parent still opens its submenu', () => {
    mount();
    ContextMenu.show(100, 100, [
        { label: 'Reply', action: 'reply', handler() {} },
        {
            label: 'Remind me',
            action: 'remind-me',
            children: [
                { label: 'In 1 hour', action: 'remind-one-hour', handler() {} },
                { label: 'Tomorrow', action: 'remind-tomorrow', handler() {} },
            ],
        },
    ]);
    const parent = navigable()[1];
    assert.equal(parent.classList.contains('has-submenu'), true);

    hover(parent);

    const labels = navigable().map((row) => row.textContent.trim());
    assert.deepEqual(labels, ['In 1 hour', 'Tomorrow'],
        'submenu mouseenter opens children instead of only syncing focus');
    ContextMenu.hide();
});
