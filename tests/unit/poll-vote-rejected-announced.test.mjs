// Regression: setupMessageEventHandlers' submitPollVote swallowed a rejected
// vote promise with `.catch(() => {})`. A network/transport failure therefore
// just re-enabled the control -- no announced error, so the vote looked like
// it silently reverted. The failure now surfaces an assertive error toast and
// preserves the vote mode for a retry. Plain stubs and scalar/attribute
// assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

let voteCalls = [];
let makeVoteResult = () => Promise.resolve(true);
let toasts = [];

const messageState = {
    voteOnPoll(...args) { voteCalls.push(['POST', ...args]); return makeVoteResult(); },
    changePollVote(...args) { voteCalls.push(['PUT', ...args]); return makeVoteResult(); },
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
    showToast(message, type) { toasts.push({ message, type }); },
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

function harness(message = { id: 'm1' }) {
    const submitBtn = makeButton({ pollId: 'p1' });
    const element = {
        querySelector() { return null; },
        querySelectorAll(selector) {
            return selector === '.poll-vote-submit' ? [submitBtn] : [];
        },
        addEventListener() {},
        setAttribute() {},
        removeAttribute() {},
    };
    setup(element, message);
    return { submitBtn, message };
}

const click = (btn) => btn.listeners.click({ stopPropagation() {} });
const settle = () => new Promise((r) => setImmediate(r));
function reset(fn) { voteCalls = []; toasts = []; makeVoteResult = fn; }

test('a rejected vote announces an error instead of reverting silently', async () => {
    reset(() => Promise.reject(new Error('network down')));
    const h = harness();
    click(h.submitBtn);
    assert.equal(h.submitBtn.disabled, true, 'busy/disabled while the vote is in flight');
    assert.equal(h.submitBtn.attrs['aria-busy'], 'true', 'busy state exposed while in flight');
    await settle();
    assert.equal(toasts.length, 1, 'exactly one error is announced');
    assert.equal(toasts[0].type, 'error', 'an error toast is an assertive live region');
    assert.match(toasts[0].message, /Failed to vote/, 'the announced copy identifies the failed action');
    assert.match(toasts[0].message, /network down/, 'the rejection detail is surfaced');
    assert.equal(h.submitBtn.disabled, false, 'button re-enabled so the vote can be retried');
    assert.equal(h.submitBtn.attrs['aria-busy'], undefined, 'busy state cleared after settling');
});

test('a rejected change vote stays in change mode and still announces', async () => {
    reset(() => Promise.reject(new Error('offline')));
    const h = harness({ id: 'm1', _forceVoteMode: true });
    click(h.submitBtn);
    await settle();
    assert.equal(voteCalls[0][0], 'PUT', 'change-vote uses PUT');
    assert.equal(h.message._forceVoteMode, true, 'failed change vote retries as a change, not a first vote');
    assert.equal(toasts.some((t) => t.type === 'error' && /Failed to vote/.test(t.message)), true,
        'the rejected change vote is announced');
});

test('a server-declined vote is not double-announced by the UI layer', async () => {
    reset(() => Promise.resolve(false));
    const h = harness();
    click(h.submitBtn);
    await settle();
    assert.equal(toasts.length, 0, 'MessageState owns the resolved { error } toast; UI must not duplicate it');
    assert.equal(h.message._forceVoteMode, undefined, 'a declined first vote is not promoted to change mode');
});
