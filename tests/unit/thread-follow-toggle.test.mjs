// Usability regression: the thread drawer rendered "Join" and "Leave" as two
// always-enabled buttons. Neither reflected membership, so clicking Join gave
// no visual confirmation and the user could not tell whether they followed the
// thread. The pair now behaves as one stateful toggle: only the applicable
// button is shown/enabled, aria-pressed reports the state, the server's thread
// detail seeds it on open, and a refused action leaves it unchanged.
//
// Boolean/scalar assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });

const toasts = [];
globalThis.showToast = (msg, tone) => { toasts.push({ msg, tone }); };
window.showToast = globalThis.showToast;

globalThis.AppState = {
    currentChannel: { id: 'chan-follow' },
    currentUser: { id: 'user-follow' },
    currentServer: null,
    channels: {},
    threads: {},
};
window.AppState = globalThis.AppState;

let member = false;
let joinResult = () => ({});
let leaveResult = () => ({});
globalThis.PlexiAPI = {
    getThread: async () => ({ name: 'Follow thread', is_member: member }),
    getThreadMessages: async () => ({ messages: [] }),
    joinThread: async () => joinResult(),
    leaveThread: async () => leaveResult(),
};
window.PlexiAPI = globalThis.PlexiAPI;

const appContainer = document.createElement('div');
appContainer.className = 'app-container';
document.body.appendChild(appContainer);

const { openThread } = await import('../../src/js/features/thread.js');
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const join = () => document.getElementById('thread-join-btn');
const leave = () => document.getElementById('thread-leave-btn');
const drawer = () => document.getElementById('thread-drawer');

function assertState(joined, label) {
    assert.equal(join().hidden, joined, `${label}: Join is hidden when joined=${joined}`);
    assert.equal(join().disabled, joined, `${label}: Join is disabled when joined=${joined}`);
    assert.equal(join().getAttribute('aria-pressed'), joined ? 'true' : 'false', `${label}: Join aria-pressed`);
    assert.equal(leave().hidden, !joined, `${label}: Leave is hidden when joined=${joined}`);
    assert.equal(leave().disabled, !joined, `${label}: Leave is disabled when joined=${joined}`);
    assert.equal(leave().getAttribute('aria-pressed'), joined ? 'true' : 'false', `${label}: Leave aria-pressed`);
}

test('opening a thread shows a single actionable follow control', async () => {
    member = false;
    await openThread('t-follow');
    await tick(); await tick();
    assertState(false, 'not a member');

    // The server detail can say the user already joined: the toggle must show
    // that state instead of offering Join again.
    member = true;
    await openThread('t-follow');
    await tick(); await tick();
    assertState(true, 'already a member');
});

test('Join/Leave flip the toggle and keep the drawer open long enough to see it', async () => {
    member = false;
    await openThread('t-follow');
    await tick(); await tick();

    join().click();
    await tick(); await tick();
    assertState(true, 'after Join');
    assert.equal(toasts.some((t) => t.msg === 'Joined'), true, 'Join confirms success');
    assert.equal(drawer().classList.contains('open'), true, 'Join does not close the drawer');

    leave().click();
    await tick(); await tick();
    assertState(false, 'after Leave');
    assert.equal(toasts.some((t) => t.msg === 'Left'), true, 'Leave confirms success');
});

test('a refused follow action leaves the toggle unchanged', async () => {
    member = false;
    await openThread('t-follow');
    await tick(); await tick();

    toasts.length = 0;
    joinResult = () => ({ error: { message: 'not permitted' } });
    join().click();
    await tick(); await tick();
    assertState(false, 'after a refused Join');
    assert.equal(toasts.some((t) => t.tone === 'error'), true, 'the refusal is reported');
    joinResult = () => ({});
});
