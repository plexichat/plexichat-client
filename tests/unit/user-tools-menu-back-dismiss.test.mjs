// Regression: the user-tools menu (#tools-btn -> #user-tools-menu) is the
// remaining menu-button popover in the app chrome with the same open/close
// shape as the notifications dropdown, but it never registered with the
// shared history-dismiss guard (ui/history-dismiss.js). With the menu open,
// browser/Android Back therefore replayed the channel entry underneath it
// instead of closing the menu. Every reveal now arms the guard (trigger
// click registers; Back runs the shared closeMenu, which restores focus to
// the trigger like Escape) and every close path unregisters through
// closeMenu: trigger re-click, outside click, Tab, Escape and menuitem
// activation (the capture-phase close that hands focus back before the
// item's own modal handler runs).
//
// Exercised against happy-dom's real history stack (pushState/back fire
// popstate); scalar/attribute assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const MARKER = '__pcxHistoryDismiss';
const tick = () => new Promise((resolve) => { setTimeout(resolve, 30); });

const window = new Window({ url: 'https://plexichat.example/app' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });

document.body.innerHTML =
    '<button id="mic-btn"></button>' +
    '<button id="deafen-btn"></button>' +
    '<button id="tools-btn" aria-haspopup="true" aria-expanded="false">Tools</button>' +
    '<div id="user-tools-menu" class="hidden" role="menu">' +
    '<button class="user-tools-item" role="menuitem">Notifications</button>' +
    '<button class="user-tools-item" role="menuitem">Audit Logs</button>' +
    '<button class="user-tools-item" role="menuitem">Bookmarks</button>' +
    '</div>' +
    '<div id="outside">Outside</div>';

// Mirror the shell popstate listener (app/listeners-shell.js): ask the
// shared guard first, and record which side of the guard each pop fell on.
let handledPops = 0;
let replayedPops = 0;
window.addEventListener('popstate', (e) => {
    if (handleHistoryPop(e)) handledPops += 1;
    else replayedPops += 1;
});

const { handleHistoryPop } = await import('../../src/js/ui/history-dismiss.js');
const { wireVoiceControls } = await import('../../src/js/features/voice/controls.js');
wireVoiceControls();

const trigger = () => document.getElementById('tools-btn');
const menu = () => document.getElementById('user-tools-menu');
const items = () => Array.from(document.querySelectorAll('.user-tools-item'));

function click(el) {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

test('Back closes the user-tools menu instead of navigating underneath it', async () => {
    click(trigger());
    assert.equal(menu().classList.contains('hidden'), false, 'menu open after trigger click');
    assert.notEqual(window.history.state?.[MARKER], undefined,
        'opening the menu pushes one marker history entry');
    assert.equal(trigger().getAttribute('aria-expanded'), 'true', 'trigger reports expanded while open');
    assert.equal(document.activeElement === items()[0], true, 'focus lands on the first menuitem');

    window.history.back();
    await tick();

    assert.equal(menu().classList.contains('hidden'), true, 'Back closed the menu');
    assert.equal(trigger().getAttribute('aria-expanded'), 'false', 'trigger reports collapsed after Back close');
    assert.equal(document.activeElement === trigger(), true, 'Back restored focus to the trigger');
    assert.equal(handledPops, 1, 'the Back pop was consumed by the history guard');
    assert.equal(replayedPops, 0, 'no navigation replayed underneath the menu');
});

test('trigger re-click unregisters and its marker cleanup pop replays nothing', async () => {
    click(trigger());
    assert.equal(menu().classList.contains('hidden'), false, 'menu reopened');

    click(trigger());
    assert.equal(menu().classList.contains('hidden'), true, 'second trigger click closes the menu');
    assert.equal(trigger().getAttribute('aria-expanded'), 'false', 'trigger reports collapsed after UI close');
    await tick();
    assert.equal(handledPops, 2, 'the marker cleanup pop after UI close was consumed by the guard');
    assert.equal(replayedPops, 0, 'the cleanup pop did not replay navigation');

    // Guard spent: an ordinary Back now falls through to navigation again.
    window.history.pushState({ channel: 'chan-back' }, '', '?channel=chan-back');
    window.history.back();
    await tick();
    assert.equal(replayedPops, 1, 'ordinary Back (menu closed) still replays navigation');
    assert.equal(menu().classList.contains('hidden'), true, 'menu stays closed');
});

test('Escape close unregisters the user-tools menu Back guard', async () => {
    click(trigger());
    assert.equal(menu().classList.contains('hidden'), false, 'menu reopened');

    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(menu().classList.contains('hidden'), true, 'Escape closes the menu');
    assert.equal(trigger().getAttribute('aria-expanded'), 'false', 'trigger reports collapsed after Escape');
    await tick();
    assert.equal(handledPops, 3, 'the marker cleanup pop after Escape was consumed by the guard');
    assert.equal(replayedPops, 1, 'no further navigation replayed');
});

test('outside-click and menuitem-activation closes unregister the Back guard', async () => {
    click(trigger());
    assert.equal(menu().classList.contains('hidden'), false, 'menu reopened');

    click(document.getElementById('outside'));
    assert.equal(menu().classList.contains('hidden'), true, 'outside click closes the menu');
    await tick();
    assert.equal(handledPops, 4, 'the marker cleanup pop after outside click was consumed by the guard');

    click(trigger());
    assert.equal(menu().classList.contains('hidden'), false, 'menu reopened again');
    click(items()[1]);
    assert.equal(menu().classList.contains('hidden'), true, 'menuitem activation closes the menu');
    assert.equal(document.activeElement === trigger(), true,
        'activation hands focus back to the trigger before any modal opens');
    await tick();
    assert.equal(handledPops, 5, 'the marker cleanup pop after activation was consumed by the guard');
    assert.equal(replayedPops, 1, 'no navigation replayed on either UI close');
});
