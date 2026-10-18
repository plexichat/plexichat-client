import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// The menu's entrance animation scales it to 0.96 and shifts it up 4px. Placing
// it with the transformed getBoundingClientRect() box made the settled menu grow
// past the cursor and swallow the click that opened it, so a double-click on the
// user avatar never reached the avatar. The menu must measure its untransformed
// layout box (offsetWidth / offsetHeight).

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
Object.defineProperty(window, 'innerHeight', { value: 720, configurable: true });
window.escapeHtml = (value) => String(value);
window.escapeAttribute = (value) => String(value);

await import('../../src/js/ui/context-menu.js');
const ContextMenu = window.ContextMenu;

function mountMenu() {
    document.body.innerHTML = `
        <div id="context-menu" class="context-menu hidden">
            <div class="context-menu-items"></div>
        </div>
    `;
    const el = document.getElementById('context-menu');
    // Happy-dom does not lay elements out, so pin the untransformed box and
    // make getBoundingClientRect reflect a mid-animation shrunken box.
    Object.defineProperty(el, 'offsetWidth', { value: 200, configurable: true });
    Object.defineProperty(el, 'offsetHeight', { value: 180, configurable: true });
    el.getBoundingClientRect = () => ({ width: 192, height: 172, top: -4, left: 0, right: 192, bottom: 168 });
    ContextMenu.element = el;
    ContextMenu._isOpen = false;
    return el;
}

const items = [
    { label: 'Online', action: 'online', handler() {} },
    { label: 'Away', action: 'away', handler() {} },
];

test('a menu opened above the cursor clears it by the gap', () => {
    const el = mountMenu();
    const x = 100;
    const y = 600;

    ContextMenu.show(x, y, items);

    const top = Number.parseFloat(el.style.top);
    const left = Number.parseFloat(el.style.left);
    assert.equal(left, x, 'the menu is anchored at the cursor x');
    assert.ok(
        top + 180 <= y,
        `the settled menu (top ${top} + 180) must not cover the cursor at y=${y}`,
    );
});

test('a menu opened below the cursor starts past it by the gap', () => {
    const el = mountMenu();
    const x = 100;
    const y = 80;

    ContextMenu.show(x, y, items);

    const top = Number.parseFloat(el.style.top);
    assert.ok(top >= y + 4, `the menu must start below the cursor (top ${top} vs y=${y})`);
});
