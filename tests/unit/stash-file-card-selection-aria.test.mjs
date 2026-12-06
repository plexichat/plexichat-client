// A11Y regression: the PlexiStash launcher file browser marks a selected card
// with `.is-selected` (and checks its select-all checkbox), but the card is an
// option in a `role="listbox"` and never carried a matching `aria-selected`.
// After a bulk select/clear or a fresh render the visual state changed while a
// screen reader still announced the old selection state. This test asserts the
// scalar selection state only (no DOM deep-diff).

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const { state } = await import('../../src/js/suite/launcher/state.js');
const { updateStashSelectionUi } = await import('../../src/js/suite/launcher/home-view.js');
const { renderDomainCard } = await import('../../src/js/suite/launcher/domain-items.js');

function setup() {
    document.body.innerHTML = '';
    const root = document.createElement('div');
    root.className = 'plexistash-filemanager';
    const list = document.createElement('div');
    list.dataset.stashItems = '';
    root.appendChild(list);
    document.body.appendChild(root);

    const a = renderDomainCard({ id: 'a', title: 'Alpha.txt', item_type: 'file' }, 'plexistash');
    const b = renderDomainCard({ id: 'b', title: 'Beta.txt', item_type: 'file' }, 'plexistash');
    list.append(a, b);
    return { a, b };
}

test('selected file card exposes role=option and aria-selected that tracks selection changes', () => {
    const { a, b } = setup();

    assert.equal(a.getAttribute('role'), 'option', 'file card is an option in the listbox');
    assert.equal(b.getAttribute('role'), 'option', 'file card is an option in the listbox');

    state.stashSelection = new Set(['a']);
    updateStashSelectionUi();
    assert.equal(a.getAttribute('aria-selected'), 'true', 'selected row reports aria-selected=true');
    assert.equal(b.getAttribute('aria-selected'), 'false', 'unselected row reports aria-selected=false');
    assert.equal(a.classList.contains('is-selected'), true, 'visual state matches');
    assert.equal(b.classList.contains('is-selected'), false, 'visual state matches');

    state.stashSelection = new Set(['b']);
    updateStashSelectionUi();
    assert.equal(a.getAttribute('aria-selected'), 'false', 'deselected row reports false');
    assert.equal(b.getAttribute('aria-selected'), 'true', 'newly selected row reports true');
    assert.equal(a.classList.contains('is-selected'), false, 'visual state matches');
    assert.equal(b.classList.contains('is-selected'), true, 'visual state matches');
});
