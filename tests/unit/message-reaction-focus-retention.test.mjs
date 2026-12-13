// Regression: activating a reaction chip repaints its message row.
//
// A reaction chip is a real <button> (keyboard reachable), and the optimistic
// toggle changes the row's render signature. MessageUI.patchMessages then
// replaces the whole row, detaching the focused chip and dropping keyboard
// focus onto <body> -- the same loss the context-menu and emoji-picker paths
// hit, because the menu hands focus back to its opener just before the repaint
// destroys it. The repaint must carry focus to the same emoji's chip in the
// fresh row, or to the row when that chip is gone.
//
// Scalar / attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const AppState = {
    currentUser: { id: 'me' },
    currentChannel: { id: 'c1' },
    messages: { c1: [] },
    messagingSettings: {},
};
globalThis.AppState = AppState;
win.AppState = AppState;

await import('../../src/js/modules/messages/message-ui.js');
const MessageUI = win.MessageUI;

const EMOJI = '\u{1F44D}';
const OTHER = '\u{1F389}';

function chip(emoji, count, me = false) {
    return `<button type="button" class="reaction${me ? ' me' : ''}" data-emoji="${emoji}" aria-pressed="${me}"><span class="reaction-emoji" aria-hidden="true">${emoji}</span><span class="reaction-count">${count}</span></button>`;
}

function row(id, chips) {
    const el = document.createElement('div');
    el.className = 'message';
    el.dataset.messageId = id;
    el.setAttribute('tabindex', '0');
    el.innerHTML = `<div class="message-content"><div class="message-reactions" role="group">${chips}</div></div>`;
    return el;
}

function mount(existingRow) {
    document.body.innerHTML = '';
    const list = document.createElement('div');
    list.id = 'messages-list';
    list.dataset.renderedChannel = 'c1';
    list.appendChild(existingRow);
    document.body.appendChild(list);
    return list;
}

const chipEmoji = () => document.activeElement?.dataset?.emoji ?? null;

test('focus stays on the same reaction chip after its row is repainted', () => {
    const oldRow = row('m1', chip(EMOJI, 1, false));
    mount(oldRow);
    const oldChip = oldRow.querySelector('.reaction');
    oldChip.focus();
    assert.equal(chipEmoji(), EMOJI, 'chip focused before the repaint');

    // The optimistic toggle has already flipped the tally in state.
    AppState.messages.c1 = [{ id: 'm1', reactions: [{ emoji: EMOJI, count: 2, me: true }] }];
    MessageUI.createMessageElement = () => row('m1', chip(EMOJI, 2, true));

    const patched = MessageUI.patchMessages('c1', {});

    assert.equal(patched.replaced, 1, 'the changed row was rebuilt');
    assert.notEqual(document.activeElement?.tagName, 'BODY', 'focus must not fall to <body>');
    assert.equal(chipEmoji(), EMOJI, 'focus moved to the same emoji chip in the fresh row');
    assert.equal(
        document.activeElement.closest('.message')?.dataset.messageId,
        'm1',
        'focus stays inside the repainted message row',
    );
});

test('focus lands on the message row when the toggled chip disappears', () => {
    const oldRow = row('m2', chip(EMOJI, 1, true));
    mount(oldRow);
    oldRow.querySelector('.reaction').focus();

    // Removing the viewer's only reaction drops the chip entirely.
    AppState.messages.c1 = [{ id: 'm2', reactions: [] }];
    MessageUI.createMessageElement = () => row('m2', chip(OTHER, 1, false));

    MessageUI.patchMessages('c1', {});

    assert.equal(chipEmoji(), null, 'the old chip is gone');
    assert.equal(document.activeElement?.dataset?.messageId, 'm2', 'focus fell back to the message row');
    assert.notEqual(document.activeElement?.tagName, 'BODY', 'focus must not fall to <body>');
});

test('a repaint that reuses the row leaves focus alone', () => {
    const oldRow = row('m3', chip(EMOJI, 1, false));
    mount(oldRow);
    oldRow.querySelector('.reaction').focus();
    const message = { id: 'm3', reactions: [{ emoji: EMOJI, count: 1, me: false }] };
    AppState.messages.c1 = [message];
    oldRow._signature = MessageUI.messageSignature(message, false);

    let rebuilt = 0;
    MessageUI.createMessageElement = () => { rebuilt += 1; return row('m3', ''); };

    const patched = MessageUI.patchMessages('c1', {});

    assert.equal(patched.reused, 1, 'the unchanged row is reused');
    assert.equal(rebuilt, 0, 'nothing was rebuilt');
    assert.equal(chipEmoji(), EMOJI, 'focus is untouched');
});

test('a repaint never steals focus from outside the message list', () => {
    const oldRow = row('m4', chip(EMOJI, 1, false));
    mount(oldRow);
    const composer = document.createElement('button');
    composer.className = 'composer';
    document.body.appendChild(composer);
    composer.focus();
    assert.equal(document.activeElement === composer, true, 'the composer owns focus');

    AppState.messages.c1 = [{ id: 'm4', reactions: [{ emoji: EMOJI, count: 2, me: true }] }];
    MessageUI.createMessageElement = () => row('m4', chip(EMOJI, 2, true));

    const patched = MessageUI.patchMessages('c1', {});

    assert.equal(patched.replaced, 1, 'the changed row was rebuilt');
    assert.equal(document.activeElement === composer, true, 'focus outside the list is untouched');
});
