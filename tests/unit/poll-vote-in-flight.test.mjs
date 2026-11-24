// Regression: voting on a poll is an async round-trip, but both vote controls
// (the per-option button and the multi-select "Vote" submit) were fire-and-
// forget. A double-click / slow network therefore POSTed the same vote twice
// and gave no visible acknowledgement until the request settled. Scalar /
// boolean assertions with plain stub elements -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

let voteCalls = [];
let gate = Promise.resolve(true);

const messageState = {
    voteOnPoll(...args) { voteCalls.push(args); return gate; },
    changePollVote(...args) { voteCalls.push(args); return gate; },
};

globalThis.document = {
    querySelectorAll() { return []; },
    getElementById() { return null; },
    addEventListener() {},
};
globalThis.AppState = {
    currentChannel: null,
    messages: {},
    currentUser: { id: 'u1' },
};
globalThis.window = {
    MessageState: messageState,
    MessageUI: {},
    MessageScroller: {},
    AppState: globalThis.AppState,
    addEventListener() {},
};

await import('../../src/js/messages.js');
const setup = globalThis.window.setupMessageEventHandlers;
assert.equal(typeof setup, 'function', 'message event handler installer is exposed');

function makeButton(dataset) {
    return {
        disabled: false,
        attrs: {},
        dataset,
        listeners: {},
        setAttribute(name, value) { this.attrs[name] = String(value); },
        removeAttribute(name) { delete this.attrs[name]; },
        closest() {
            return {
                dataset: { pollId: 'p1' },
                querySelectorAll(selector) {
                    return selector === '.poll-option-checkbox:checked'
                        ? [{ dataset: { optionId: 'o1' } }]
                        : [];
                },
            };
        },
        addEventListener(type, fn) { this.listeners[type] = fn; },
        querySelectorAll(selector) {
            return selector === '.poll-option-checkbox:checked'
                ? [{ dataset: { optionId: 'o1' } }]
                : [];
        },
    };
}

function harness() {
    const submitBtn = makeButton({ pollId: 'p1' });
    const optionBtn = makeButton({ optionId: 'o1' });
    const element = {
        querySelector() { return null; },
        querySelectorAll(selector) {
            if (selector === '.poll-vote-submit') return [submitBtn];
            if (selector === '.poll-option-button') return [optionBtn];
            return [];
        },
        addEventListener() {},
        setAttribute() {},
        removeAttribute() {},
    };
    const message = { id: 'm1' };
    setup(element, message);
    return { submitBtn, optionBtn, message };
}

function click(btn) {
    btn.listeners.click({ stopPropagation() {} });
}

function reset(g) {
    voteCalls = [];
    gate = g;
}

test('rapid repeated clicks on the Vote button issue a single request', () => {
    reset(new Promise(() => {}));
    const h = harness();
    click(h.submitBtn);
    click(h.submitBtn);
    assert.equal(voteCalls.length, 1, 'a second click while a vote is in flight must not issue another request');
});

test('rapid repeated clicks on a poll option issue a single request', () => {
    reset(new Promise(() => {}));
    const h = harness();
    click(h.optionBtn);
    click(h.optionBtn);
    assert.equal(voteCalls.length, 1, 'a second option click while a vote is in flight must not issue another request');
});

test('the vote button exposes an in-progress state and clears it after settling', async () => {
    let resolve;
    const g = new Promise((r) => { resolve = r; });
    reset(g);
    const h = harness();
    click(h.submitBtn);
    assert.equal(h.submitBtn.disabled, true, 'button is disabled while the vote is in flight');
    assert.equal(h.submitBtn.attrs['aria-busy'], 'true', 'busy state is exposed while in flight');
    resolve(true);
    await g;
    await new Promise((r) => setImmediate(r));
    assert.equal(h.submitBtn.disabled, false, 'button is re-enabled once the vote settles');
    assert.equal(h.submitBtn.attrs['aria-busy'], undefined, 'busy state is removed after settling');
});
