/**
 * Escape arbitration for stacked PlexiSuite overlays.
 *
 * The app picker and the settings menu listen for Escape on document. When the
 * command palette or the keyboard cheatsheet is opened above either of them,
 * both handlers used to react to the same press: one Escape closed the top
 * overlay AND the popover underneath. The shell now joins a shared overlay
 * stack, and only the topmost layer may claim Escape (marking the event
 * handled so lower document listeners stay put).
 *
 * shell.js auto-boots on import, so this test gives happy-dom the minimal
 * chrome it wires and then drives the real handlers with real key events.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/suite' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.HTMLElement = window.HTMLElement;
globalThis.KeyboardEvent = window.KeyboardEvent;
globalThis.Event = window.Event;
globalThis.MouseEvent = window.MouseEvent;
globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
globalThis.cancelAnimationFrame = () => {};
globalThis.fetch = async () => { throw new Error('offline in test'); };

document.body.innerHTML = `
  <div class="suite-frame">
    <button id="plexisuite-home-btn" type="button"></button>
    <div id="suite-app-picker" class="hidden"></div>
    <button id="suite-settings-btn" type="button"></button>
    <div id="suite-settings-menu" class="hidden"></div>
  </div>
  <div id="suite-command-palette" class="hidden"></div>
  <div id="suite-shortcuts-overlay" class="hidden"></div>
`;

window.PlexiAPI = {
    init: () => Promise.resolve(),
    isAuthenticated: async () => true,
    getMe: async () => null,
};

await import('../../src/js/suite/shell.js');
// boot() awaits authentication after wiring the chrome; flush its microtasks.
await new Promise((resolve) => { setTimeout(resolve, 50); });

const byId = (id) => document.getElementById(id);
const shown = (id) => !byId(id).classList.contains('hidden');
const press = (target, key, extras = {}) => target.dispatchEvent(
    new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extras }),
);
const paletteInput = () => byId('suite-command-palette').querySelector('.suite-palette-input');
const cheatsheetClose = () => byId('suite-shortcuts-overlay').querySelector('.suite-shortcuts-close');
const openPalette = () => press(document.body, 'k', { ctrlKey: true });
const openCheatsheet = () => press(document.body, '?');

test('Escape in the command palette does not also close the app picker', () => {
    byId('plexisuite-home-btn').click();
    assert.equal(shown('suite-app-picker'), true, 'picker opened');

    openPalette();
    assert.equal(shown('suite-command-palette'), true, 'palette opened above the picker');

    press(paletteInput(), 'Escape');
    assert.equal(shown('suite-command-palette'), false, 'palette closed');
    assert.equal(shown('suite-app-picker'), true, 'picker stayed open under the palette');

    press(document.body, 'Escape');
    assert.equal(shown('suite-app-picker'), false, 'next Escape closes the picker itself');
});

test('Escape in the command palette does not also close the settings menu', () => {
    byId('suite-settings-btn').click();
    assert.equal(shown('suite-settings-menu'), true, 'settings menu opened');

    openPalette();
    assert.equal(shown('suite-command-palette'), true, 'palette opened above the menu');

    press(paletteInput(), 'Escape');
    assert.equal(shown('suite-command-palette'), false, 'palette closed');
    assert.equal(shown('suite-settings-menu'), true, 'menu stayed open under the palette');

    press(document.body, 'Escape');
    assert.equal(shown('suite-settings-menu'), false, 'next Escape closes the menu itself');
});

test('Escape in the cheatsheet does not also close the app picker', () => {
    byId('plexisuite-home-btn').click();
    assert.equal(shown('suite-app-picker'), true, 'picker opened');

    openCheatsheet();
    assert.equal(shown('suite-shortcuts-overlay'), true, 'cheatsheet opened above the picker');

    press(cheatsheetClose(), 'Escape');
    assert.equal(shown('suite-shortcuts-overlay'), false, 'cheatsheet closed');
    assert.equal(shown('suite-app-picker'), true, 'picker stayed open under the cheatsheet');

    press(document.body, 'Escape');
    assert.equal(shown('suite-app-picker'), false, 'next Escape closes the picker itself');
});

test('Escape in the cheatsheet does not also close the settings menu', () => {
    byId('suite-settings-btn').click();
    assert.equal(shown('suite-settings-menu'), true, 'settings menu opened');

    openCheatsheet();
    assert.equal(shown('suite-shortcuts-overlay'), true, 'cheatsheet opened above the menu');

    press(cheatsheetClose(), 'Escape');
    assert.equal(shown('suite-shortcuts-overlay'), false, 'cheatsheet closed');
    assert.equal(shown('suite-settings-menu'), true, 'menu stayed open under the cheatsheet');

    press(document.body, 'Escape');
    assert.equal(shown('suite-settings-menu'), false, 'next Escape closes the menu itself');
});
