/**
 * Regression: the shared PlexiSuite "Export ▾" dropdown (role="menu" with
 * role="menuitem" children) had no Escape handling — keyboard users could not
 * dismiss it or return focus to the trigger. Scalar assertions only; no DOM
 * deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { renderExportDropdown } = await import('../../src/js/suite/shared/workspace-header.js');

const key = (k) => new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

function build() {
    document.body.innerHTML = '';
    let exported = null;
    const wrapper = renderExportDropdown(
        [{ id: 'html', label: 'HTML' }, { id: 'pdf', label: 'PDF' }],
        (format) => { exported = format.id; },
    );
    document.body.appendChild(wrapper);
    return {
        wrapper,
        toggle: wrapper.querySelector('button'),
        menu: wrapper.querySelector('.plexisuite-export-menu'),
        items: wrapper.querySelectorAll('.plexisuite-export-item'),
        getExported: () => exported,
    };
}

test('export dropdown exposes a menu with menuitems and starts closed', () => {
    const { toggle, menu, items } = build();
    assert.equal(menu.getAttribute('role'), 'menu');
    assert.equal(items.length, 2);
    assert.equal(items[0].getAttribute('role'), 'menuitem');
    assert.equal(toggle.getAttribute('aria-haspopup'), 'true');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(menu.classList.contains('hidden'), true);
});

test('Escape closes the export dropdown and restores focus to the toggle', () => {
    const { toggle, menu } = build();
    click(toggle);
    assert.equal(menu.classList.contains('hidden'), false, 'menu open after trigger click');
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');

    toggle.focus();
    assert.equal(document.activeElement === toggle, true, 'trigger focused before Escape');
    document.dispatchEvent(key('Escape'));

    assert.equal(menu.classList.contains('hidden'), true, 'Escape hides the menu');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false', 'aria-expanded reset');
    assert.equal(document.activeElement === toggle, true, 'focus returned to trigger');
});

test('Escape works from a menuitem and across repeated open cycles', () => {
    const { toggle, menu, items } = build();

    click(toggle);
    items[1].focus();
    assert.equal(document.activeElement === items[1], true, 'menuitem focused');
    document.dispatchEvent(key('Escape'));
    assert.equal(menu.classList.contains('hidden'), true, 'Escape closes with focus on menuitem');
    assert.equal(document.activeElement === toggle, true, 'focus restored from menuitem');

    // Reopen: the keydown listener must be re-registered, not leaked/stale.
    click(toggle);
    assert.equal(menu.classList.contains('hidden'), false, 'menu reopens');
    document.dispatchEvent(key('Escape'));
    assert.equal(menu.classList.contains('hidden'), true, 'Escape closes again');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false', 'aria-expanded reset again');
});

test('selecting a menuitem still fires the export callback and closes', () => {
    const { toggle, menu, items, getExported } = build();
    click(toggle);
    assert.equal(menu.classList.contains('hidden'), false);
    click(items[0]);
    assert.equal(getExported(), 'html', 'onExport invoked with format id');
    assert.equal(menu.classList.contains('hidden'), true, 'menu closes after selection');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
});
