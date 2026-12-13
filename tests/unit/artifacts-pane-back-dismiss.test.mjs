// Regression: the artifacts pane (#artifacts-pane) is a fixed overlay on
// mobile with the same open/close shape as the thread drawer and the
// threads LIST pane, but it never registered with the shared
// history-dismiss guard (ui/history-dismiss.js). With the pane open,
// browser/Android Back therefore replayed the channel entry underneath
// instead of closing the pane -- the same defect the settings drawer fix
// (af71dbab) and the threads-pane registration (01ae57a9) already solved
// for their panels. Every reveal path now arms the guard
// (revealArtifactsPane, exported as a genuine idempotent openPane) and
// every close path unregisters through closeArtifactsPane, so Back closes
// the pane restoring focus to its opener, and a UI close pops the marker
// without that cleanup pop replaying navigation either. The whiteboard
// capability-notice path, which used to reveal the pane by removing
// `hidden` directly, delegates to openPane (with a registered fallback).
//
// Exercised against happy-dom's real history stack (pushState/back fire
// popstate); scalar/attribute assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const MARKER = '__pcxHistoryDismiss';
const tick = () => new Promise((resolve) => setTimeout(resolve, 30));

const window = new Window({ url: 'https://plexichat.example/app' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
globalThis.DOMParser = window.DOMParser;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.requestAnimationFrame = (cb) => cb();

globalThis.showToast = () => {};
window.showToast = globalThis.showToast;

globalThis.AppState = {
    currentChannel: { id: 'chan-back', channel_type: 'text' },
    currentUser: { id: 'user-back' },
    currentServer: null,
};
window.AppState = globalThis.AppState;

globalThis.PlexiAPI = {
    request: async () => ({ artifacts_whiteboard: { state: 'available' } }),
    getArtifacts: async () => ({ items: [] }),
};
window.PlexiAPI = globalThis.PlexiAPI;

document.body.innerHTML =
    '<button id="artifacts-toggle-btn">Artifacts</button>' +
    '<aside id="artifacts-pane" class="hidden" aria-label="Artifacts">' +
    '<button id="artifacts-new-btn">New</button>' +
    '<button id="artifacts-close-btn" aria-label="Close artifacts pane">×</button>' +
    '<input id="artifacts-search" aria-label="Search artifacts" />' +
    '<button id="artifacts-search-clear" hidden>Clear</button>' +
    '<select id="artifacts-sort" aria-label="Sort artifacts"></select>' +
    '<div id="artifacts-type-filter" role="tablist"></div>' +
    '<div id="artifacts-capability-notice" class="hidden"></div>' +
    '<div id="artifacts-list"></div>' +
    '</aside>';

// Swallow the opener button's own navigation in fixtures below via a
// history entry the test pushes itself; the shell popstate listener in the
// real app (app/listeners-shell.js) asks the same shared guard first, so
// mirror that here and record which side of the guard each pop fell on.
let handledPops = 0;
let replayedPops = 0;
window.addEventListener('popstate', (e) => {
    if (handleHistoryPop(e)) handledPops += 1;
    else replayedPops += 1;
});

const { handleHistoryPop } = await import('../../src/js/ui/history-dismiss.js');
const { ArtifactsPane } = await import('../../src/js/artifacts.js');
const { WhiteboardManager } = await import('../../src/js/whiteboard.js');

ArtifactsPane.init();

const pane = () => document.getElementById('artifacts-pane');
const toggle = () => document.getElementById('artifacts-toggle-btn');

function click(el) {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

test('Back closes the artifacts pane instead of navigating underneath it', async () => {
    const opener = toggle();
    opener.focus();
    click(opener);
    assert.equal(pane().classList.contains('hidden'), false, 'pane open after toggle click');
    assert.notEqual(window.history.state?.[MARKER], undefined,
        'opening the pane pushes one marker history entry');
    assert.equal(document.activeElement === document.getElementById('artifacts-close-btn'), true,
        'focus landed on the pane close control on open');
    assert.equal(opener.getAttribute('aria-expanded'), 'true', 'toggle reports expanded while open');

    window.history.back();
    await tick();

    assert.equal(pane().classList.contains('hidden'), true, 'Back closed the pane');
    assert.equal(document.activeElement === opener, true, 'Back restored focus to the pane opener');
    assert.equal(opener.getAttribute('aria-expanded'), 'false', 'toggle reports collapsed after Back close');
    assert.equal(opener.getAttribute('aria-label'), 'Show artifacts', 'toggle name tracks the closed pane');
    assert.equal(handledPops, 1, 'the Back pop was consumed by the history guard');
    assert.equal(replayedPops, 0, 'no navigation replayed underneath the pane');
});

test('UI close unregisters the pane and its marker cleanup pop replays nothing', async () => {
    const opener = toggle();
    opener.focus();
    click(opener);
    assert.equal(pane().classList.contains('hidden'), false, 'pane reopened');

    click(document.getElementById('artifacts-close-btn'));
    assert.equal(pane().classList.contains('hidden'), true, 'close button closes the pane');
    assert.equal(document.activeElement === opener, true, 'close button restores focus to the opener');
    assert.equal(opener.getAttribute('aria-expanded'), 'false', 'toggle reports collapsed after UI close');
    await tick();
    assert.equal(handledPops, 2, 'the marker cleanup pop after UI close was consumed by the guard');
    assert.equal(replayedPops, 0, 'the cleanup pop did not replay navigation');

    // Guard spent: an ordinary Back now falls through to navigation again.
    window.history.pushState({ channel: 'chan-back' }, '', '?channel=chan-back');
    window.history.back();
    await tick();
    assert.equal(replayedPops, 1, 'ordinary Back (pane closed) still replays navigation');
    assert.equal(pane().classList.contains('hidden'), true, 'pane stays closed');
});

test('openPane is a genuine idempotent open: no second marker, no focus steal, still Back-guarded', async () => {
    const opener = toggle();
    opener.focus();
    ArtifactsPane.openPane();
    assert.equal(pane().classList.contains('hidden'), false, 'pane open via openPane');
    const markerToken = window.history.state?.[MARKER];
    assert.notEqual(markerToken, undefined, 'openPane pushes one marker history entry');

    const search = document.getElementById('artifacts-search');
    search.focus();
    ArtifactsPane.openPane();
    assert.equal(pane().classList.contains('hidden'), false, 'second openPane leaves the pane open (no toggle-close)');
    assert.equal(window.history.state?.[MARKER], markerToken, 'second openPane pushes no new marker entry');
    assert.equal(document.activeElement === search, true, 'second openPane does not steal focus');

    window.history.back();
    await tick();
    assert.equal(pane().classList.contains('hidden'), true, 'Back closed the openPane-revealed pane');
    assert.equal(document.activeElement === opener, true, 'Back restored focus to the original opener');
    assert.equal(handledPops, 3, 'the Back pop was consumed by the history guard');
    assert.equal(replayedPops, 1, 'no further navigation replayed');
});

test('whiteboard capability-notice reveal is Back-guarded', async () => {
    globalThis.AppState.capabilities = {
        artifacts_whiteboard: { state: 'unavailable', message: 'Whiteboards are unavailable.' },
    };
    const opener = toggle();
    opener.focus();
    await WhiteboardManager.create();
    assert.equal(pane().classList.contains('hidden'), false,
        'capability notice revealed the pane');
    assert.notEqual(window.history.state?.[MARKER], undefined,
        'whiteboard reveal pushes one marker history entry');
    assert.equal(opener.getAttribute('aria-expanded'), 'true',
        'toggle reports expanded while notice-revealed pane is open');

    window.history.back();
    await tick();
    assert.equal(pane().classList.contains('hidden'), true, 'Back closed the notice-revealed pane');
    assert.equal(opener.getAttribute('aria-expanded'), 'false', 'toggle reports collapsed after Back close');
    assert.equal(handledPops, 4, 'the Back pop was consumed by the history guard');
    assert.equal(replayedPops, 1, 'no further navigation replayed');
    delete globalThis.AppState.capabilities;
});
