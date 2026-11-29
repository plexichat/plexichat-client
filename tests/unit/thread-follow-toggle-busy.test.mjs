// Usability regression for the Join/Leave follow toggle: the request used to
// run with no busy state and no in-flight guard, a fast double-click posted the
// same join/leave twice, and a successful flip hid/disabled the focused button
// and stranded keyboard focus. Both controls now show disable + aria-busy for
// the whole round trip, a single in-flight flag rejects a concurrent click, a
// successful flip hands focus to the now-visible opposite control, and a
// refusal restores the previous control and its focus.
//
// Scalar/behavioural assertions only; no happy-dom DOM deep-diff (see
// scripts/run-node-test.mjs for why).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.requestAnimationFrame = (cb) => cb();

const toasts = [];
globalThis.showToast = (msg, tone) => { toasts.push({ msg, tone }); };
window.showToast = globalThis.showToast;

globalThis.AppState = {
    currentChannel: { id: 'chan-toggle' },
    currentUser: { id: 'user-toggle' },
    currentServer: null,
    channels: {},
    threads: {},
};
window.AppState = globalThis.AppState;

let member = false;
let joinResult = () => ({});
let leaveResult = () => ({});
let joinCalls = 0;
let leaveCalls = 0;
let joinDeferred = null;
let leaveDeferred = null;
const deferred = () => {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
};
globalThis.PlexiAPI = {
    getThread: async () => ({ name: 'Toggle thread', is_member: member }),
    getThreadMessages: async () => ({ messages: [] }),
    joinThread: () => {
        joinCalls += 1;
        return joinDeferred ? joinDeferred.promise : Promise.resolve(joinResult());
    },
    leaveThread: () => {
        leaveCalls += 1;
        return leaveDeferred ? leaveDeferred.promise : Promise.resolve(leaveResult());
    },
};
window.PlexiAPI = globalThis.PlexiAPI;

const appContainer = document.createElement('div');
appContainer.className = 'app-container';
document.body.appendChild(appContainer);

const { openThread } = await import('../../src/js/features/thread.js');
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const settle = async () => { await tick(); await tick(); await tick(); };

const join = () => document.getElementById('thread-join-btn');
const leave = () => document.getElementById('thread-leave-btn');
const drawer = () => document.getElementById('thread-drawer');

async function openFresh(isMember) {
    member = isMember;
    if (drawer()?.classList.contains('open')) document.getElementById('thread-close-btn').click();
    await openThread('t-toggle');
    await settle();
}

test('both follow controls show a busy state for the whole request', async () => {
    await openFresh(false);
    assert.equal(join().hidden, false, 'precondition: Join visible');
    assert.equal(leave().disabled, true, 'precondition: Leave disabled');

    joinDeferred = deferred();
    join().focus();
    join().click();
    assert.equal(join().disabled, true, 'Join disabled while in flight');
    assert.equal(leave().disabled, true, 'Leave also disabled while in flight');
    assert.equal(join().getAttribute('aria-busy'), 'true', 'Join marked busy');
    assert.equal(leave().getAttribute('aria-busy'), 'true', 'Leave marked busy');

    joinDeferred.resolve(joinResult());
    joinDeferred = null;
    await settle();
    assert.equal(join().getAttribute('aria-busy'), null, 'Join busy cleared on success');
    assert.equal(leave().getAttribute('aria-busy'), null, 'Leave busy cleared on success');
    assert.equal(join().hidden, true, 'Join hidden after success');
    assert.equal(join().disabled, true, 'Join disabled after success');
    assert.equal(leave().hidden, false, 'Leave visible after success');
    assert.equal(leave().disabled, false, 'Leave enabled after success');
});

test('a concurrent second click cannot fire a second toggle request', async () => {
    await openFresh(false);
    joinCalls = 0;
    leaveCalls = 0;
    joinDeferred = deferred();

    // dispatchEvent reaches the listener even on a now-disabled control, so
    // this exercises the in-flight guard rather than relying on disabled.
    join().dispatchEvent(new window.Event('click', { bubbles: true }));
    join().dispatchEvent(new window.Event('click', { bubbles: true }));
    assert.equal(joinCalls, 1, 'double click joins only once');

    joinDeferred.resolve(joinResult());
    joinDeferred = null;
    await settle();

    leaveDeferred = deferred();
    leave().dispatchEvent(new window.Event('click', { bubbles: true }));
    leave().dispatchEvent(new window.Event('click', { bubbles: true }));
    assert.equal(leaveCalls, 1, 'double click leaves only once');
    leaveDeferred.resolve(leaveResult());
    leaveDeferred = null;
    await settle();
});

test('a successful flip focuses the now-visible opposite control', async () => {
    await openFresh(false);
    join().focus();
    assert.equal(document.activeElement, join(), 'precondition: Join holds focus');

    joinDeferred = deferred();
    join().click();
    joinDeferred.resolve(joinResult());
    joinDeferred = null;
    await settle();
    assert.ok(document.activeElement === leave(), 'Join success moves focus to Leave');
    assert.equal(drawer().classList.contains('open'), true, 'the toggle keeps the drawer open');

    leave().focus();
    assert.ok(document.activeElement === leave(), 'precondition: Leave holds focus');
    leaveDeferred = deferred();
    leave().click();
    leaveDeferred.resolve(leaveResult());
    leaveDeferred = null;
    await settle();
    assert.equal(document.activeElement, join(), 'Leave success moves focus to Join');
    assert.equal(join().hidden, false, 'Join is visible again after Leave');
});

test('a refused toggle restores the control and never strands focus', async () => {
    await openFresh(false);
    join().focus();
    assert.equal(document.activeElement, join(), 'precondition: Join holds focus');

    joinDeferred = deferred();
    joinResult = () => ({ error: { message: 'not permitted' } });
    join().click();
    assert.equal(join().getAttribute('aria-busy'), 'true', 'busy shown while the refusal is pending');
    joinDeferred.resolve(joinResult());
    joinDeferred = null;
    await settle();
    assert.equal(join().hidden, false, 'refused Join stays visible');
    assert.equal(join().disabled, false, 'refused Join is re-enabled');
    assert.equal(leave().disabled, true, 'Leave stays disabled after refusal');
    assert.equal(join().getAttribute('aria-busy'), null, 'busy cleared on refusal');
    assert.equal(leave().getAttribute('aria-busy'), null, 'busy cleared on refusal');
    assert.equal(document.activeElement, join(), 'focus stays on the clicked control');
    assert.equal(toasts.some((t) => t.tone === 'error'), true, 'the refusal is reported');
    joinResult = () => ({});

    await openFresh(true);
    leave().focus();
    leaveDeferred = deferred();
    leaveResult = () => ({ error: { message: 'cannot leave' } });
    leave().click();
    leaveDeferred.resolve(leaveResult());
    leaveDeferred = null;
    await settle();
    assert.equal(leave().hidden, false, 'refused Leave stays visible');
    assert.equal(leave().disabled, false, 'refused Leave is re-enabled');
    assert.ok(document.activeElement === leave(), 'focus stays on Leave');
    leaveResult = () => ({});
});
