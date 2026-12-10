// Regression: the threads LIST pane (#threads-pane) is a fixed overlay on
// mobile with the same open/close shape as the thread DETAIL drawer
// (#thread-drawer), but only the drawer registered with the shared
// history-dismiss guard (ui/history-dismiss.js). With the pane open on
// mobile, browser/Android Back therefore replayed the channel entry
// underneath instead of closing the pane -- the same defect the settings
// drawer fix (af71dbab) and the thread-drawer registration already solved
// for their panels. showThreadsPane() now registers the pane and its close
// button unregisters through closeThreadsPane(), so Back closes the pane
// (restoring focus to its opener) and a UI close pops the marker without
// that cleanup pop replaying navigation either.
//
// Exercised against happy-dom's real history stack (pushState/back fire
// popstate); scalar/attribute assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const MARKER = '__pcxHistoryDismiss';
const tick = () => new Promise((resolve) => setTimeout(resolve, 30));

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.requestAnimationFrame = (cb) => cb();

globalThis.showToast = () => {};
window.showToast = globalThis.showToast;

globalThis.AppState = {
    currentChannel: { id: 'chan-back' },
    currentUser: { id: 'user-back' },
    currentServer: null,
    channels: {},
    threads: {},
};
window.AppState = globalThis.AppState;

globalThis.PlexiAPI = {
    listChannelThreads: async () => [{ id: 't-back', name: 'Back thread', message_count: 1, state: 'active' }],
};
window.PlexiAPI = globalThis.PlexiAPI;

const appContainer = document.createElement('div');
appContainer.className = 'app-container';
document.body.appendChild(appContainer);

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
const { showThreadsPane } = await import('../../src/js/features/thread.js');

function addOpener(label) {
    const opener = document.createElement('button');
    opener.textContent = label;
    document.body.appendChild(opener);
    opener.focus();
    return opener;
}

test('Back closes the threads pane instead of navigating underneath it', async () => {
    const opener = addOpener('Show threads');
    await showThreadsPane();
    const pane = document.getElementById('threads-pane');
    assert.ok(pane, 'threads pane rendered');
    assert.equal(pane.classList.contains('open'), true, 'pane open');
    assert.notEqual(window.history.state?.[MARKER], undefined,
        'opening the pane pushes one marker history entry');

    window.history.back();
    await tick();

    assert.equal(pane.classList.contains('open'), false, 'Back closed the pane');
    assert.equal(document.activeElement === opener, true, 'Back restored focus to the pane opener');
    assert.equal(handledPops, 1, 'the Back pop was consumed by the history guard');
    assert.equal(replayedPops, 0, 'no navigation replayed underneath the pane');
});

test('UI close unregisters the pane and its marker cleanup pop replays nothing', async () => {
    const opener = addOpener('Show threads again');
    await showThreadsPane();
    const pane = document.getElementById('threads-pane');
    assert.equal(pane.classList.contains('open'), true, 'pane reopened');

    document.getElementById('threads-close-btn').click();
    assert.equal(pane.classList.contains('open'), false, 'close button closes the pane');
    assert.equal(document.activeElement === opener, true, 'close button restores focus to the opener');
    await tick();
    assert.equal(handledPops, 2, 'the marker cleanup pop after UI close was consumed by the guard');
    assert.equal(replayedPops, 0, 'the cleanup pop did not replay navigation');

    // Guard spent: an ordinary Back now falls through to navigation again.
    window.history.pushState({ channel: 'chan-back' }, '', '?channel=chan-back');
    window.history.back();
    await tick();
    assert.equal(replayedPops, 1, 'ordinary Back (pane closed) still replays navigation');
    assert.equal(pane.classList.contains('open'), false, 'pane stays closed');
});
