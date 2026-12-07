// UX regression: a context-menu action frequently opens a dialog (Bookmark,
// Forward, Report, Pinned messages ...). openModal() captures
// document.activeElement as the dialog's opener and closeModal() restores it
// later. ContextMenu._activateRow() used to run the item's handler FIRST and
// call hide() afterwards, so the handler saw focus on the (still-open) menu
// row. A dialog opened from that handler therefore remembered the menu row as
// its opener; once the menu was hidden that row was a stale focus target and
// dismissing the dialog dropped focus on a hidden menuitem instead of the real
// invoking control. The fix closes the menu and restores opener focus before
// running the handler. Assertions are scalar (booleans / class membership) and
// never deep-diff a happy-dom DOM object.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
Object.defineProperty(window, 'innerHeight', { value: 720, configurable: true });

const { default: ContextMenu } = await import('../../src/js/ui/context-menu.js');
window.ContextMenu = ContextMenu;

function mount() {
    document.body.innerHTML = `
        <button id="opener">Open</button>
        <div id="context-menu" class="context-menu hidden">
            <div class="context-menu-items"></div>
        </div>
    `;
    const menu = document.getElementById('context-menu');
    Object.defineProperty(menu, 'offsetWidth', { value: 220, configurable: true });
    Object.defineProperty(menu, 'offsetHeight', { value: 120, configurable: true });
    ContextMenu.element = menu;
    ContextMenu._isOpen = false;
    ContextMenu._previouslyFocused = null;
    ContextMenu._cachedKey = null;
    ContextMenu._cachedContainer = null;
    ContextMenu._cachedFirstChild = null;
    ContextMenu._cachedChildCount = -1;
    document.getElementById('opener').focus();
    return { menu, opener: document.getElementById('opener') };
}

// The singleton's document-level keydown listener is registered by init().
// Mount once so init() can find the menu element; later mounts replace the
// body but the listener persists and ContextMenu.element points to the new menu.
mount();
ContextMenu.init();

// Open a one-item menu and activate it through `activate(clickRow)`. The item's
// handler records what a dialog opener (openModal) would capture at that exact
// moment: whether the menu is already hidden and whether focus is on the real
// opener rather than the menu row.
function observeAction(activate) {
    const { menu, opener } = mount();
    const seen = { hidden: null, focusOnOpener: null, focusInMenu: null };
    ContextMenu.show(100, 100, [{
        label: 'Open dialog',
        action: 'open-dialog',
        handler: () => {
            seen.hidden = menu.classList.contains('hidden');
            seen.focusOnOpener = document.activeElement === opener;
            seen.focusInMenu = menu.contains(document.activeElement);
        },
    }]);
    assert.equal(document.activeElement?.getAttribute('role'), 'menuitem',
        'focus is inside the menu after it opens');
    activate(menu);
    return { menu, opener, seen };
}

test('pointer activation closes the menu and restores opener focus before the handler runs', () => {
    const { menu, opener, seen } = observeAction((m) => {
        m.querySelector('.context-menu-item').click();
    });

    assert.equal(seen.hidden, true, 'the menu is hidden before the action opens a dialog');
    assert.equal(seen.focusOnOpener, true, 'a dialog opened by the action captures the real opener');
    assert.equal(seen.focusInMenu, false, 'the stale menu row is not captured as the dialog opener');
    assert.equal(ContextMenu._isOpen, false, 'menu state is closed');
    assert.equal(document.activeElement === opener, true, 'focus remains on the opener');
});

test('keyboard Enter activation closes the menu and restores opener focus before the handler runs', () => {
    const { opener, seen } = observeAction(() => {
        document.dispatchEvent(new window.KeyboardEvent('keydown', {
            key: 'Enter', bubbles: true, cancelable: true,
        }));
    });

    assert.equal(seen.hidden, true, 'the menu is hidden before Enter-activated dialog opens');
    assert.equal(seen.focusOnOpener, true, 'Enter activation restores opener focus first');
    assert.equal(seen.focusInMenu, false, 'no hidden menuitem is left as the dialog opener');
    assert.equal(document.activeElement === opener, true, 'focus returns to the opener');
});
