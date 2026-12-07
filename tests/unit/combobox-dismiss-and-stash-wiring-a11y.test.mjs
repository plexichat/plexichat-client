// A11Y regression: combobox popups must not leave aria-activedescendant
// pointing into a dismissed listbox, and the PlexiStash share-user search must
// declare the combobox/listbox contract its result options already implement.
// These assert only scalar attributes — no DOM-node deep diffs.

import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://app.example/app.html' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
globalThis.HTMLElement = win.HTMLElement;
win.renderSpinner = () => document.createElement('span');
win.showToast = () => {};
win.confirm = () => false;

const { createCommandPalette: createUiPalette } = await import('../../src/js/ui/command-palette.js');
const { closeActiveDialog } = await import('../../src/js/ui/dialog.js');
const { createCommandPalette: createCorePalette } = await import('../../src/js/ui/palette-core.js');

afterEach(() => {
    while (closeActiveDialog(null)) { /* drain */ }
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

test('UI command palette Escape collapses the combobox and clears the active descendant', async () => {
    const palette = createUiPalette({
        commands: [{ id: 'save', label: 'Save', group: 'File' }],
    }).open();

    assert.equal(palette.search.getAttribute('role'), 'combobox');
    assert.equal(palette.search.getAttribute('aria-controls'), palette.list.id);
    const activeId = palette.search.getAttribute('aria-activedescendant');
    assert.ok(activeId, 'an option is active while the palette is open');

    palette.search.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await palette.result;

    assert.equal(palette.search.getAttribute('aria-expanded'), 'false');
    assert.equal(palette.search.hasAttribute('aria-activedescendant'), false,
        'no stale active descendant survives dismissal');
});

test('core command palette close clears the active descendant', () => {
    const palette = createCorePalette({
        commands: [{ id: 'save', label: 'Save', group: 'File' }],
        now: () => 1000,
    });
    palette.open();
    const input = palette.element.querySelector('.pcx-palette-input');
    assert.equal(input.getAttribute('role'), 'combobox');
    assert.equal(input.getAttribute('aria-controls'), input.closest('[role="dialog"]')
        .querySelector('.pcx-palette-list').id);
    assert.ok(input.getAttribute('aria-activedescendant'), 'an option is active while open');

    palette.close();

    assert.equal(input.getAttribute('aria-expanded'), 'false');
    assert.equal(input.hasAttribute('aria-activedescendant'), false,
        'closing leaves no active descendant pointing into the hidden listbox');
    palette.destroy();
});

// The share picker needs the same happy-dom fetch stub as its existing test.
const PEOPLE = [{ id: 1, username: 'alice', display_name: 'Alice' }];
globalThis.fetch = async (url) => {
    if (String(url).includes('/search/users')) {
        return new Response(JSON.stringify({ items: PEOPLE }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
        });
    }
    return new Response(JSON.stringify({ error: { message: 'nope' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
    });
};
const { mountStashWorkspace } = await import('../../src/js/suite/apps/plexistash/workspace.js');

function mountShareSearch() {
    const host = document.createElement('div');
    document.body.appendChild(host);
    mountStashWorkspace(host, { id: '7', title: 'Report.txt', item_type: 'file' }, { onBack() {} });
    const shareBtn = Array.from(host.querySelectorAll('button'))
        .find((b) => b.textContent.trim() === 'Share');
    shareBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const dialog = document.querySelector('[role="dialog"]');
    return { host, dialog, search: dialog.querySelector('.plexistash-share-searchrow input') };
}

test('PlexiStash share search is a combobox driving the user results listbox', async () => {
    const { dialog, search } = mountShareSearch();
    const results = dialog.querySelector('.plexistash-share-results');

    assert.equal(search.getAttribute('role'), 'combobox');
    assert.equal(search.getAttribute('aria-autocomplete'), 'list');
    assert.equal(search.getAttribute('aria-controls'), results.id);
    assert.equal(results.getAttribute('role'), 'listbox');
    assert.ok(results.getAttribute('aria-label'), 'the result listbox is named');
    assert.equal(search.getAttribute('aria-expanded'), 'false', 'collapsed before searching');

    search.value = 'al';
    search.dispatchEvent(new win.Event('input', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 450));
    assert.equal(search.getAttribute('aria-expanded'), 'true', 'expanded while results are shown');

    search.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(search.getAttribute('aria-expanded'), 'false', 'Escape collapses the popup');
});
