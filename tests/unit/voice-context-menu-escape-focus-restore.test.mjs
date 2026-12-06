// Regression: the voice participant context menu advertises role="menu" and
// advertises the popup with aria-haspopup="menu" on its trigger. Escape closed
// it by removing the mounted menu, which dropped focus onto the removed node
// (i.e. <body>). Keyboard users lost their place and had to tab back through
// the page. Dismissal must hand focus back to the control that opened it, the
// same contract the shared context menu and the other ARIA menus honour.
//
// Assertions are scalar (focus identity, element presence, role names) only:
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

function bootVoice() {
    const window = new Window({ url: 'https://plexichat.example' });
    window.getAvatarColor = () => '#5865f2';
    window.AppState = { currentUser: { id: '7', username: 'You' }, ws: null };
    window.eval(voiceSource());
    return { vm: window.VoiceManager, window };
}

function menuEvent() {
    return { preventDefault() {}, clientX: 10, clientY: 20 };
}

function makeTrigger(doc) {
    const trigger = doc.createElement('div');
    trigger.setAttribute('tabindex', '0');
    trigger.setAttribute('aria-haspopup', 'menu');
    doc.body.appendChild(trigger);
    return trigger;
}

test('Escape dismissal restores focus to the participant that opened the menu', () => {
    const { vm, window } = bootVoice();
    const doc = window.document;
    const trigger = makeTrigger(doc);
    trigger.focus();
    assert.equal(doc.activeElement === trigger, true, 'trigger focused before open');

    vm._showParticipantContextMenu(menuEvent(), 'peer-1');
    const menu = doc.getElementById('voice-context-menu');
    assert.ok(menu, 'menu mounted');
    assert.equal(menu.getAttribute('role'), 'menu', 'menu keeps its ARIA role');
    const firstItem = menu.querySelector('[role="menuitem"]');
    assert.ok(firstItem, 'menu exposes a menuitem');
    assert.equal(doc.activeElement === firstItem, true, 'focus enters the menu on open');

    doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));

    assert.equal(doc.getElementById('voice-context-menu'), null, 'Escape removes the menu');
    assert.equal(doc.activeElement === trigger, true,
        'focus must return to the invoking control after Escape');
});

test('outside-click dismissal also restores focus to the opener', () => {
    const { vm, window } = bootVoice();
    const doc = window.document;
    const trigger = makeTrigger(doc);
    trigger.focus();

    vm._showParticipantContextMenu(menuEvent(), 'peer-2');
    assert.ok(doc.getElementById('voice-context-menu'), 'menu mounted');

    vm._hideParticipantContextMenu();

    assert.equal(doc.getElementById('voice-context-menu'), null, 'menu removed');
    assert.equal(doc.activeElement === trigger, true,
        'focus must return to the opener on any dismissal path');
});

test('no focus restoration when the opener is no longer connected', () => {
    const { vm, window } = bootVoice();
    const doc = window.document;
    const trigger = makeTrigger(doc);
    trigger.focus();
    vm._showParticipantContextMenu(menuEvent(), 'peer-3');
    // A reconnect can tear the participant row down while the menu is open.
    trigger.remove();

    vm._hideParticipantContextMenu();

    assert.equal(doc.getElementById('voice-context-menu'), null, 'menu removed');
    assert.equal(doc.activeElement === doc.body, true,
        'a detached opener must not receive focus back');
});
