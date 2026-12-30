// UX regression: the context menu is position: fixed and is placed once from
// the opening pointer event. Scrolling the page (or any nested scroller) or
// resizing the viewport left it pinned at stale viewport coordinates over
// unrelated content: a menu opened on a message row stayed over whatever row
// scrolled under it, and its actions could no longer be trusted to target what
// the user saw. The shared tooltip already dismisses on scroll; the context
// menu must do the same, and also on resize. Scrolling the menu's OWN
// scrollport (a long menu scrolls internally) must keep it open - that scroll
// is how the user reaches the lower items.
//
// Assertions are scalar (class membership, booleans, focus identity) and never
// deep-diff a happy-dom DOM object.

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
        <div id="scroller"><div style="height: 2000px"></div></div>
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
    ContextMenu._activeIndex = -1;
    ContextMenu._levels = [];
    ContextMenu._cachedKey = null;
    ContextMenu._cachedContainer = null;
    ContextMenu._cachedFirstChild = null;
    ContextMenu._cachedChildCount = -1;
    const opener = document.getElementById('opener');
    opener.focus();
    return { menu, opener, scroller: document.getElementById('scroller') };
}

// init() registers the document/window listeners once. Later mounts replace
// the body; ContextMenu.element is repointed at the new menu.
mount();
ContextMenu.init();

const items = [{ label: 'Copy Text', action: 'copy', handler() {} }];

test('scrolling the page dismisses the open menu and restores the opener focus', () => {
    const { menu, opener } = mount();
    ContextMenu.show(100, 100, items);
    assert.equal(ContextMenu._isOpen, true, 'precondition: the menu is open');
    assert.equal(menu.contains(document.activeElement), true,
        'precondition: focus moved into the menu');

    window.dispatchEvent(new window.Event('scroll'));

    assert.equal(menu.classList.contains('hidden'), true,
        'a page scroll dismisses the stale fixed-position menu');
    assert.equal(ContextMenu._isOpen, false, 'the open state is cleared');
    assert.equal(document.activeElement === opener, true,
        'focus returns to the trigger instead of a hidden row');
});

test('scrolling a nested scroller dismisses the open menu too', () => {
    const { menu, scroller } = mount();
    ContextMenu.show(100, 100, items);

    scroller.dispatchEvent(new window.Event('scroll'));

    assert.equal(menu.classList.contains('hidden'), true,
        'capture-phase scroll handles nested scrollports, not just the page');
});

test('scrolling the menu itself keeps it open', () => {
    const { menu } = mount();
    ContextMenu.show(100, 100, items);

    // The menu is its own overflow-y scrollport: scrolling it is how the user
    // reaches lower items, so it must not dismiss the menu.
    menu.dispatchEvent(new window.Event('scroll'));

    assert.equal(menu.classList.contains('hidden'), false,
        'an internal menu scroll must not dismiss the menu');
    assert.equal(ContextMenu._isOpen, true, 'the menu is still open');
    ContextMenu.hide();
});

test('resizing the viewport dismisses the open menu', () => {
    const { menu } = mount();
    ContextMenu.show(100, 100, items);

    window.dispatchEvent(new window.Event('resize'));

    assert.equal(menu.classList.contains('hidden'), true,
        'a resize invalidates the clamped coordinates');
    assert.equal(ContextMenu._isOpen, false, 'the open state is cleared');
});
