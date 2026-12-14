// The shared suite workspace-header "Export" toggle (renderExportDropdown
// in suite/shared/workspace-header.js) painted aria-haspopup/aria-expanded
// and showed/hid the whole .plexisuite-export-menu panel, but never named
// that panel: the toggle carried no aria-controls and the menu had no id.
// Assistive tech announced a disclosure with no controlled target. Name the
// whole menu (unique per instance) on the toggle from construction, as the
// suite settings/app-picker toggles already do for their panels.
//
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { renderExportDropdown } = await import('../../src/js/suite/shared/workspace-header.js');

const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

function build() {
    const wrapper = renderExportDropdown(
        [{ id: 'html', label: 'HTML' }, { id: 'pdf', label: 'PDF' }],
        () => {},
    );
    return {
        wrapper,
        toggle: wrapper.querySelector('button'),
        menu: wrapper.querySelector('.plexisuite-export-menu'),
        items: wrapper.querySelectorAll('.plexisuite-export-item'),
    };
}

test('export toggle names the whole menu panel it controls, from construction', () => {
    document.body.innerHTML = '';
    const { toggle, menu, items } = build();
    document.body.appendChild(toggle.closest('.plexisuite-export-dropdown'));
    assert.equal(menu.getAttribute('role'), 'menu', 'controlled panel is the menu element');
    assert.match(menu.id, /^plexisuite-export-menu-\d+$/, 'menu carries a stable export-menu id');
    assert.equal(toggle.getAttribute('aria-controls'), menu.id,
        'toggle aria-controls names the whole menu panel, not an inner item');
    assert.equal(toggle.getAttribute('aria-controls') === items[0].id, false,
        'toggle does not name only an inner menuitem');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false', 'toggle starts collapsed');

    click(toggle);
    assert.equal(toggle.getAttribute('aria-expanded'), 'true', 'toggle paints open state');
    assert.equal(toggle.getAttribute('aria-controls'), menu.id,
        'aria-controls still names the whole menu while open');
});

test('coexisting export dropdowns get distinct ids and each names only its own menu', () => {
    document.body.innerHTML = '';
    const first = build();
    const second = build();
    document.body.append(first.wrapper, second.wrapper);
    assert.notEqual(first.menu.id, second.menu.id, 'menu ids are unique per dropdown instance');
    assert.equal(first.toggle.getAttribute('aria-controls'), first.menu.id);
    assert.equal(second.toggle.getAttribute('aria-controls'), second.menu.id);
    assert.equal(document.getElementById(first.menu.id) === first.menu, true,
        'first toggle target resolves to its own menu element');
    assert.equal(document.getElementById(second.menu.id) === second.menu, true,
        'second toggle target resolves to its own menu element');
});
