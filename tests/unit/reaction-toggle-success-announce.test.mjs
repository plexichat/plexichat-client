// Regression: a successful reaction toggle was silent to assistive tech.
// The optimistic repaint updates aria-pressed and the chip's accessible name,
// but toggleReaction only announced failures. The success path now routes a
// success toast through the shared announcer so screen readers hear the outcome.
// Plain stubs + scalar assertions only -- no happy-dom, no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = {};
globalThis.document = { getElementById() { return null; }, createElement() { return {}; } };
globalThis.AppState = {};

await import('../../src/js/modules/messages/message-state.js');
const MessageState = globalThis.window.MessageState;

const CHANNEL = 'reaction-announce-channel';
const EMOJI = '\u{1F44D}';

function setup(reaction, api) {
    const message = { id: 'm1', reactions: reaction ? [reaction] : [] };
    const state = {
        currentUser: { id: 'u1' },
        currentChannel: { id: CHANNEL },
        messages: { [CHANNEL]: [message] },
    };
    globalThis.AppState = state;
    globalThis.window.AppState = state;
    const toasts = [];
    const showToast = (text, type) => { toasts.push({ message: String(text), type }); };
    globalThis.showToast = showToast;
    globalThis.window.showToast = showToast;
    globalThis.PlexiAPI = api;
    return { message, toasts };
}

const okApi = () => ({
    addReaction: async () => ({}),
    removeReaction: async () => ({}),
});

test('adding a reaction announces success naming the emoji', async () => {
    const { message, toasts } = setup(null, okApi());
    await MessageState.toggleReaction('m1', EMOJI, () => {});

    assert.equal(message.reactions[0].me, true, 'reaction is owned locally');
    assert.equal(toasts.length, 1, 'exactly one announcement');
    assert.equal(toasts[0].type, 'success', 'announced as success');
    assert.match(toasts[0].message, /Reaction added/, 'outcome is named');
    assert.match(toasts[0].message, new RegExp(EMOJI), 'emoji is named');
});

test('removing a reaction announces success naming the emoji', async () => {
    const { message, toasts } = setup({ emoji: EMOJI, count: 1, me: true }, okApi());
    await MessageState.toggleReaction('m1', EMOJI, () => {});

    assert.equal(message.reactions.length, 0, 'reaction is gone locally');
    assert.equal(toasts.length, 1, 'exactly one announcement');
    assert.equal(toasts[0].type, 'success', 'announced as success');
    assert.match(toasts[0].message, /Reaction removed/, 'outcome is named');
    assert.match(toasts[0].message, new RegExp(EMOJI), 'emoji is named');
});

test('a refused toggle still announces a failure, never a false success', async () => {
    const { toasts } = setup(null, {
        addReaction: async () => ({ error: { message: 'permission denied' } }),
        removeReaction: async () => ({}),
    });
    await MessageState.toggleReaction('m1', EMOJI, () => {});

    assert.equal(toasts.length, 1, 'exactly one announcement');
    assert.equal(toasts[0].type, 'error', 'announced as an error');
    assert.match(toasts[0].message, /permission denied/);
    assert.doesNotMatch(toasts[0].message, /Reaction added/, 'no false success');
});
