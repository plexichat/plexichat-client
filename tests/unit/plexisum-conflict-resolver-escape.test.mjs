// UX regression: the PlexiSum conflict resolver is a modal dialog
// (role="dialog" / aria-modal="true") appended to document.body, but it could
// only be dismissed by tabbing to Cancel or Apply: Escape did nothing, and
// closing it left keyboard focus on the removed overlay instead of the control
// that opened it. This mirrors the export dialog and the shared panel
// primitives, which cancel on Escape and restore the opener.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { renderConflictResolver } = await import(
    '../../src/js/suite/apps/plexisum/workspace-conflict.js'
);

const cell = (row, column, value) => ({ row, column, value_type: 'text', value });

function conflicts() {
    return [
        {
            key: '0:0', row: 0, column: 0, address: 'A1',
            local: cell(0, 0, 'mine'), server: cell(0, 0, 'theirs'),
            localText: 'mine', serverText: 'theirs',
        },
    ];
}

/** Mount the resolver with a focused opener, like the real toolbar control. */
async function mount(options = {}) {
    const opener = document.createElement('button');
    opener.textContent = 'Resolve';
    document.body.appendChild(opener);
    opener.focus();
    const overlay = renderConflictResolver({ conflicts: conflicts(), ...options });
    document.body.appendChild(overlay);
    await Promise.resolve(); // flush the deferred focus-into-dialog microtask
    return { opener, overlay };
}

function pressEscape(target) {
    target.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Escape', bubbles: true, cancelable: true,
    }));
}

function click(el) {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

test('Escape dismisses the resolver, cancels once and restores opener focus', async () => {
    let cancelled = 0;
    const { opener, overlay } = await mount({ onCancel: () => { cancelled += 1; } });
    const first = overlay.querySelector('.psr-all-local');
    assert.equal(document.activeElement, first, 'focus starts inside the dialog');

    pressEscape(first);

    assert.equal(overlay.isConnected, false, 'overlay is removed from the document');
    assert.equal(cancelled, 1, 'Escape cancels exactly once');
    assert.equal(document.activeElement, opener, 'focus returns to the control that opened it');
});

test('Cancel keeps the opener as the focus target', async () => {
    let cancelled = 0;
    const { opener, overlay } = await mount({ onCancel: () => { cancelled += 1; } });

    click(overlay.querySelector('.psr-cancel'));

    assert.equal(overlay.isConnected, false);
    assert.equal(cancelled, 1);
    assert.equal(document.activeElement, opener);
});

test('Apply restores opener focus and still resolves every decision', async () => {
    let resolved = null;
    const { opener, overlay } = await mount({ onResolve: (decisions) => { resolved = decisions; } });

    click(overlay.querySelector('.psr-apply'));

    assert.equal(overlay.isConnected, false);
    assert.deepEqual(resolved.map((decision) => decision.choice), ['server']);
    assert.equal(document.activeElement, opener);
});
