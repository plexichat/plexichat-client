// Usability regression: the threads pane is built once and reused across
// opens. Its "Show archived"/"Show active" toggle kept its selection only in
// the reused element's dataset/text. Closing the pane and reopening it always
// loads the ACTIVE list, but never reset that toggle — so the button still read
// "Show active" (archived) while active rows were mounted, and the next click
// hit the stale "back to active" branch (appearing to do nothing).
//
// Scalar/boolean assertions only; no happy-dom DOM deep-diff. This file fails
// on the broken tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', {
    value: window.navigator,
    configurable: true,
});

const ACTIVE = [{ id: 'a1', name: 'Active thread', message_count: 1 }];
const ARCHIVED = [{ id: 'r1', name: 'Archived thread', message_count: 2 }];

let activeCalls = 0;
let archivedCalls = 0;

globalThis.AppState = {
    currentUser: { id: 'user-a' },
    currentChannel: { id: 'chan-1' },
    currentServer: { id: 'srv-1' },
    threads: {},
};
window.AppState = globalThis.AppState;

globalThis.PlexiAPI = {
    listChannelThreads: async () => { activeCalls++; return ACTIVE; },
    listArchivedThreads: async () => { archivedCalls++; return ARCHIVED; },
};
window.PlexiAPI = globalThis.PlexiAPI;
window.showToast = () => {};

const { showThreadsPane } = await import('../../src/js/features/thread.js');

// Poll on an observable counter instead of a fixed number of microtask/macrotask
// ticks: the async click handler's continuation timing must not affect the test.
async function until(predicate, max = 50) {
    for (let i = 0; i < max && !predicate(); i++) {
        await new Promise((resolve) => setImmediate(resolve));
    }
    return predicate();
}

const toggle = () => document.getElementById('threads-archived-toggle');
// happy-dom reports an unset dataset key as undefined; treat that as the
// active mode (the app writes '' explicitly when it resets the toggle).
const mode = () => toggle()?.dataset.mode ?? '';
const label = () => toggle()?.textContent ?? '<missing>';

test('archived toggle selection is reset to match the applied list on reopen', async () => {
    document.body.innerHTML = '<div class="app-container"></div>';

    await showThreadsPane();
    assert.equal(await until(() => activeCalls >= 1), true, 'first open loaded the active list');
    assert.equal(mode(), '', 'baseline: toggle starts in active mode');
    assert.equal(label(), 'Show archived', 'baseline: toggle offers to show archived');

    // Switch to the archived view: both the applied list and the visible toggle
    // must agree.
    toggle().click();
    assert.equal(await until(() => archivedCalls === 1), true, 'archived list was applied');
    assert.equal(mode(), 'archived', 'toggle reflects the archived view');
    assert.equal(label(), 'Show active', 'toggle now offers to show active');

    // Close and reopen WITHOUT removing the pane: the real app reuses the one
    // element and its listener, and always loads the active list on open.
    document.getElementById('threads-pane')?.classList.remove('open');
    await showThreadsPane();
    assert.equal(await until(() => activeCalls >= 2), true, 'reopen loaded the active list');

    // The visible toggle must agree with that applied active view. Before the
    // fix it still read "Show active"/archived here.
    assert.equal(mode(), '', 'reopen resets the toggle to active mode');
    assert.equal(label(), 'Show archived', 'reopen resets the toggle label');

    // One click must now actually switch to archived. Before the fix this click
    // hit the stale "back to active" branch and never re-applied the archived
    // list (archivedCalls stayed at 1).
    toggle().click();
    assert.equal(await until(() => archivedCalls === 2), true, 'one click after reopen applies the archived view');
    assert.equal(mode(), 'archived', 'toggle returns to archived mode');
});
