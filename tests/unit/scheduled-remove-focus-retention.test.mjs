// Regression: cancelling a scheduled message re-renders the bounded list, which
// detaches the focused cancel button. Focus then falls back to <body> and
// keyboard users lose their place in the modal. After a cancellation, focus
// must move to a sensible target -- the row that slid into the removed slot,
// the last remaining row, or the list container when nothing remains. Scalar/
// boolean assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
window.showToast = () => {};
globalThis.showToast = window.showToast;

const MESSAGES = [
    { id: '1', content: 'first', scheduled_at: 1718452800000 },
    { id: '2', content: 'second', scheduled_at: 1718452800001 },
];

let messages = [];

function setup(initial = MESSAGES) {
    document.getElementById('scheduled-messages-modal')?.remove();
    messages = initial.map((m) => ({ ...m }));
    globalThis.AppState = {
        currentChannel: { id: 'chan-1' },
        currentUser: { id: 'user-1' },
    };
    window.AppState = globalThis.AppState;
}

globalThis.PlexiAPI = {
    listScheduledMessages: async () => ({ scheduled_messages: messages.map((m) => ({ ...m })) }),
    cancelScheduledMessage: async (id) => {
        messages = messages.filter((m) => String(m.id) !== String(id));
        return {};
    },
};
window.PlexiAPI = globalThis.PlexiAPI;

await import('../../src/js/ui/bounded-list.js');
const { showScheduledMessagesModal } = await import('../../src/js/features/scheduled.js');

const settle = () => new Promise((r) => setImmediate(r));

function buttons() {
    return document.querySelectorAll('.feature-item-remove');
}

test('cancelling the focused scheduled message moves focus to the remaining row, not <body>', async () => {
    setup();
    await showScheduledMessagesModal();
    assert.equal(buttons().length, 2, 'two cancel buttons render');

    const first = buttons()[0];
    first.focus();
    assert.equal(document.activeElement === first, true, 'first cancel button focused before cancellation');

    first.click();
    await settle();

    assert.equal(buttons().length, 1, 'one scheduled message remains after cancellation');
    const remaining = buttons()[0];
    assert.equal(document.activeElement === remaining, true,
        'focus moved to the remaining cancel button instead of <body>');
});

test('cancelling the last focused scheduled message moves focus to the list container, not <body>', async () => {
    setup([MESSAGES[0]]);
    await showScheduledMessagesModal();
    assert.equal(buttons().length, 1, 'one cancel button renders');

    const only = buttons()[0];
    only.focus();
    assert.equal(document.activeElement === only, true, 'cancel button focused before cancellation');

    only.click();
    await settle();

    const list = document.getElementById('scheduled-messages-list');
    assert.equal(buttons().length, 0, 'no scheduled rows remain');
    assert.equal(document.activeElement === list, true,
        'focus moved to the list container instead of <body>');
});
