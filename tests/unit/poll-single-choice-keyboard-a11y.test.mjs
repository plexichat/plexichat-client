// A11y regression: single-choice poll options are role="radio" in a labelled
// radiogroup. Keyboard users must be able to move between them with the arrow
// keys (roving tabindex) without accidentally casting a vote.
// Scalar/attribute assertions on plain stub elements -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

let voteCalls = 0;

const messageState = {
    voteOnPoll() { voteCalls += 1; return Promise.resolve(true); },
    changePollVote() { voteCalls += 1; return Promise.resolve(true); },
};

globalThis.document = {
    querySelectorAll() { return []; },
    getElementById() { return null; },
    addEventListener() {},
};
globalThis.AppState = { currentChannel: null, messages: {}, currentUser: { id: 'u1' } };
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
        dataset,
        disabled: false,
        attrs: {},
        focusCalls: 0,
        listeners: {},
        setAttribute(name, value) { this.attrs[name] = String(value); },
        removeAttribute(name) { delete this.attrs[name]; },
        addEventListener(type, fn) { this.listeners[type] = fn; },
        focus() { this.focusCalls += 1; },
        closest() { return { dataset: { pollId: 'p1' } }; },
    };
}

function harness() {
    const buttons = [makeButton({ optionId: 'a' }), makeButton({ optionId: 'b' }), makeButton({ optionId: 'c' })];
    const element = {
        querySelector() { return null; },
        querySelectorAll(selector) { return selector === '.poll-option-button' ? buttons : []; },
        addEventListener() {},
        setAttribute() {},
        removeAttribute() {},
    };
    setup(element, { id: 'm1' });
    return buttons;
}

function key(btn, keyName) {
    btn.listeners.keydown({ key: keyName, preventDefault() {} });
}

test('ArrowRight/ArrowDown move focus to the next radio option', () => {
    const buttons = harness();
    key(buttons[0], 'ArrowRight');
    assert.equal(buttons[1].focusCalls, 1, 'focus moves to the next option');
    assert.equal(buttons[0].attrs.tabindex, '-1', 'the previous option leaves the tab order');
    assert.equal(buttons[1].attrs.tabindex, '0', 'the focused option is the single tab stop');
    key(buttons[1], 'ArrowDown');
    assert.equal(buttons[2].focusCalls, 1, 'ArrowDown also advances');
});

test('ArrowLeft wraps around and Home/End jump to the ends', () => {
    const buttons = harness();
    key(buttons[0], 'ArrowLeft');
    assert.equal(buttons[2].focusCalls, 1, 'ArrowLeft wraps to the last option');
    key(buttons[2], 'End');
    assert.equal(buttons[2].focusCalls, 2, 'End keeps the last option focused');
    key(buttons[2], 'Home');
    assert.equal(buttons[0].focusCalls, 1, 'Home jumps to the first option');
});

test('arrow navigation does not cast a vote', () => {
    voteCalls = 0;
    const buttons = harness();
    key(buttons[0], 'ArrowRight');
    key(buttons[1], 'ArrowDown');
    assert.equal(voteCalls, 0, 'moving focus never submits a vote');
    buttons[1].listeners.click({ stopPropagation() {} });
    assert.equal(voteCalls, 1, 'activating the option still votes');
});
